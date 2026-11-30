import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { agendar, desagendar } from './agenda.js';
import { lerCartao, observarCartao } from './cartao.js';
import { abrirChrome } from './chrome.js';
import { DIAS, dataDe, decidir, horarioAtual, minutoDe, minutosTrabalhados, paraHora } from './horario.js';
import { Pagina, dormir } from './pagina.js';
import { incluirPonto, prepararPonto } from './ponto.js';
import { lerSenha, salvarSenha } from './senha.js';

const raiz = join(dirname(fileURLToPath(import.meta.url)), '..');
const dados = resolve(process.env.PONTO_DADOS ?? raiz);
const arquivoTentativa = join(dados, '.ultima-tentativa');
const comando = process.argv[2] ?? 'executar';

function log(m) {
  const linha = `[${new Date().toLocaleString('pt-BR')}] ${m}`;
  console.log(linha);
  if (comando === 'executar') appendFileSync(join(dados, 'registros.log'), `${linha}\n`);
}

function lerConfig() {
  const c = JSON.parse(readFileSync(resolve(process.env.PONTO_CONFIG ?? join(raiz, 'config.json')), 'utf8'));
  const hora = /^([01]\d|2[0-3]):[0-5]\d$/;
  if (!c.usuario) throw new Error('Preencha "usuario" no config.json');
  if (!['folha', 'identificador'].includes(c.tipoLogin)) throw new Error('"tipoLogin" deve ser "folha" ou "identificador"');
  if (!c.horarios.length || !c.horarios.every((h) => hora.test(h))) throw new Error('"horarios" deve usar o formato "07:30"');
  if (c.horarios.length % 2 || c.horarios.some((h, i) => i && h <= c.horarios[i - 1])) {
    throw new Error('"horarios" deve estar em ordem e em pares de entrada e saída');
  }
  if (!hora.test(c.cargaDiaria)) throw new Error('"cargaDiaria" deve usar o formato "08:00"');
  if (!(c.toleranciaMinutos > 0) || !(c.esperaMaximaMinutos >= 0)) {
    throw new Error('"toleranciaMinutos" e "esperaMaximaMinutos" devem ser números');
  }
  if (!c.diasDaSemana.length || !c.diasDaSemana.every((d) => DIAS.includes(d))) throw new Error(`"diasDaSemana" aceita: ${DIAS.join(', ')}`);
  return c;
}

async function entrar(pagina, config, senha) {
  await pagina.esperar('carregar a tela de login', async () => ({ ok: await pagina.existe('login-senha') }));
  if (config.tipoLogin === 'identificador') {
    await pagina.clicar({ id: 'dropdown-tipo-usuario-autenticacao' });
    await pagina.clicar({ id: 'n-identificador' });
  }
  await pagina.digitar('login-numero-folha', String(config.usuario));
  await pagina.digitar('login-senha', senha);
  await pagina.clicar({ id: 'login-entrar' });
  try {
    await pagina.esperar('entrar', async () => ({ ok: !(await pagina.existe('login-senha')) }));
  } catch (e) {
    throw new Error(`Login não concluído (${e.message}). Tela: ${(await pagina.texto()).slice(0, 400)}`);
  }
}

// Abre o navegador, faz login, roda a tarefa e fecha tudo.
async function comSessao(config, tarefa) {
  const senha = lerSenha(join(raiz, '.senha'));
  const chrome = await abrirChrome({ ...config, perfil: join(dados, '.perfil') });
  const pagina = new Pagina(chrome, config.tempoLimiteSegundos * 1000);
  try {
    if (config.permitirLocalizacao) {
      await chrome.enviar('Browser.grantPermissions', {
        origin: new URL(config.url).origin,
        permissions: ['geolocation'],
      });
    }
    const cartao = await observarCartao(chrome);
    await pagina.ir(config.url);
    await entrar(pagina, config, senha);
    log('Login feito');
    const resultado = await tarefa(pagina, cartao);
    await dormir(config.segundosAntesDeFechar * 1000);
    return resultado;
  } finally {
    try {
      writeFileSync(join(dados, 'ultima-tela.png'), await pagina.foto());
    } catch {
      // A imagem é só um registro; sem ela o resultado não muda.
    }
    await chrome.fechar();
  }
}

async function cartaoComLog(pagina, cartao) {
  const batidas = await lerCartao(pagina, cartao);
  log(`Cartão de hoje: ${batidas.map(paraHora).join(', ') || 'sem batidas'} (períodos fechados: ${paraHora(minutosTrabalhados(batidas))})`);
  return batidas;
}

const jaTentou = (chave) => existsSync(arquivoTentativa) && readFileSync(arquivoTentativa, 'utf8') === chave;

async function executar(config) {
  const { chave, indice, motivo } = horarioAtual(config);
  if (!chave) return log(`Nada a fazer: ${motivo}`);
  if (jaTentou(chave)) return log(`Nada a fazer: ${chave} já teve uma tentativa`);
  const dia = chave.slice(0, 10);

  // Uma sessão: lê o cartão e marca, ou devolve o minuto em que a carga fecha.
  const sessao = () => comSessao(config, async (pagina, cartao) => {
    const decisao = decidir(config, indice, await cartaoComLog(pagina, cartao));
    if (decisao.pular) return log(`Nada a fazer: ${decisao.pular}`);
    if (minutoDe(new Date()) < decisao.aPartirDe) return decisao.aPartirDe;

    await prepararPonto(pagina);
    const mensagem = await incluirPonto(pagina, () => {
      const agora = new Date();
      const minuto = minutoDe(agora);
      if (dataDe(agora) !== dia || minuto < decisao.aPartirDe || minuto >= decisao.ate) {
        throw new Error('O horário passou antes do clique; nada foi marcado.');
      }
      if (jaTentou(chave)) throw new Error(`${chave} já teve uma tentativa; nada foi marcado.`);
      // Gravado antes do clique: na dúvida, nunca marca duas vezes o mesmo horário.
      writeFileSync(arquivoTentativa, chave);
    });
    log(`Ponto incluído (${chave}): ${mensagem}`);
  });

  const saida = await sessao();
  if (saida === undefined) return;
  log(`A carga de ${config.cargaDiaria} fecha às ${paraHora(saida)}. Aguardando com o navegador fechado.`);
  await dormir(new Date().setHours(0, saida, 0, 0) - Date.now());
  // Nova sessão: relê o cartão, pois ele pode ter mudado durante a espera.
  const outra = await sessao();
  if (outra !== undefined) throw new Error(`O cartão mudou durante a espera (carga fecha às ${paraHora(outra)}). Nada foi marcado.`);
}

const testar = (config) => comSessao(config, async (pagina, cartao) => {
  await cartaoComLog(pagina, cartao);
  await prepararPonto(pagina);
  log('Teste OK: cartão lido e botão Incluir Ponto pronto. Nenhum ponto foi marcado.');
});

const listar = (config) => comSessao(config, async (pagina) => {
  await dormir(4000);
  console.table(await pagina.listar());
});

try {
  if (comando === 'senha') {
    salvarSenha(join(raiz, '.senha'));
    log('Senha salva (cifrada pelo Windows)');
  } else if (comando === 'agendar') {
    const config = lerConfig();
    lerSenha(join(raiz, '.senha'));
    agendar(config, raiz);
    log(`Agendado: ${config.horarios.join(', ')} (${config.diasDaSemana.join(', ')})`);
  } else if (comando === 'desagendar') {
    desagendar(lerConfig(), raiz);
    log('Agendamento removido');
  } else if (comando === 'executar') {
    await executar(lerConfig());
  } else if (comando === 'testar') {
    await testar(lerConfig());
  } else if (comando === 'listar') {
    await listar(lerConfig());
  } else {
    throw new Error(`Comando desconhecido: ${comando}`);
  }
} catch (e) {
  log(`ERRO: ${e.message}`);
  process.exitCode = 1;
}
