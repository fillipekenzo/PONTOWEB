import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { manterAcordado, suspenderSeAcordouSozinho } from './acordado.js';
import { agendar, desagendar } from './agenda.js';
import { lerCartao, observarCartao } from './cartao.js';
import { abrirChrome } from './chrome.js';
import { DIAS, antecedencia, dataDe, decidir, horarioAtual, dependeDoCartao, janelaDeClique, minutoDe, minutoSorteado, minutosTrabalhados, paraHora, paraMinutos } from './horario.js';
import { Pagina, dormir } from './pagina.js';
import { abrirLogin, continuarConectado, incluirPonto, prepararPonto } from './ponto.js';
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
  if (!Number.isInteger(c.variacaoMinutos ?? 0) || c.variacaoMinutos < 0 || c.variacaoMinutos > 15) {
    throw new Error('"variacaoMinutos" deve ser um número inteiro de 0 a 15');
  }
  if (!Number.isInteger(c.tentarPorMinutos ?? 0) || c.tentarPorMinutos < 0) throw new Error('"tentarPorMinutos" deve ser um número inteiro de minutos');
  // As tentativas de um horário não podem invadir o início do próximo (a tarefa ignoraria o próximo).
  c.horarios.slice(1).forEach((h, i) => {
    const ultimoClique = paraMinutos(c.horarios[i]) + (c.variacaoMinutos ?? 0) + janelaDeClique(c);
    if (ultimoClique >= paraMinutos(h) - antecedencia(c, i + 1)) {
      throw new Error(`"tentarPorMinutos" é grande demais: as tentativas de ${c.horarios[i]} invadiriam o horário ${h}`);
    }
  });
  if (typeof (c.suspenderAoTerminar ?? false) !== 'boolean') throw new Error('"suspenderAoTerminar" deve ser true ou false');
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
  if (!(await continuarConectado(pagina))) log('Aviso: não consegui marcar "Continuar conectado"; o login continua normalmente.');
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
    if (await abrirLogin(pagina, config.url, log)) {
      log('Sessão continua conectada (sem login)');
    } else {
      await entrar(pagina, config, senha);
      log('Login feito');
    }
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

const MINUTOS_ENTRE_TENTATIVAS = 2;
const jaTentou = (chave) => existsSync(arquivoTentativa) && readFileSync(arquivoTentativa, 'utf8') === chave;

// Devolve true quando a batida está garantida (marcada agora ou já no cartão) ou não há ponto hoje.
async function executar(config) {
  const { chave, indice, motivo, semPonto } = horarioAtual(config);
  if (!chave) {
    log(`Nada a fazer: ${motivo}`);
    return !!semPonto;
  }
  if (jaTentou(chave)) {
    log(`Nada a fazer: ${chave} já teve uma tentativa`);
    return false;
  }
  manterAcordado();
  const dia = chave.slice(0, 10);
  const ultima = indice === config.horarios.length - 1;

  // Entrada e saídas de intervalo só dependem do sorteio: espera o minuto com o navegador fechado.
  if (!dependeDoCartao(config, indice)) {
    const alvo = minutoSorteado(config, dia, indice);
    log(`Horário do dia para ${config.horarios[indice]}: ${paraHora(alvo)}`);
    await dormir(new Date().setHours(0, alvo, 0, 0) - Date.now());
  }

  let clicou = false;
  // Até que minuto continua tentando: pelo cartão (decidir) ou, antes de lê-lo, pelo maior horário possível.
  let limite = paraMinutos(config.horarios[indice]) + (config.variacaoMinutos ?? 0)
    + (ultima ? config.esperaMaximaMinutos : 0) + janelaDeClique(config);

  // Uma sessão: lê o cartão e marca. Depois de um clique sem confirmação, só confere o cartão: nunca clica de novo.
  const sessao = () => comSessao(config, async (pagina, cartao) => {
    let batidas;
    try {
      batidas = await cartaoComLog(pagina, cartao);
    } catch (e) {
      if (clicou && e.pendente) return { marcado: 'A batida aparece em processamento no cartão.' };
      throw e;
    }
    if (clicou) {
      if (batidas.length > indice) return { marcado: 'A batida apareceu no cartão.' };
      throw new Error('o clique não teve confirmação e o cartão ainda não mostra a batida');
    }
    const decisao = decidir(config, indice, batidas, dia);
    if (decisao.pular) return { marcado: `Nada a fazer: ${decisao.pular}` };
    limite = decisao.ate;
    if (minutoDe(new Date()) < decisao.aPartirDe) return { esperarAte: decisao.aPartirDe };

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
      clicou = true;
    });
    return { marcado: `Ponto incluído (${chave}): ${mensagem}` };
  });

  for (let falhas = 0; ;) {
    // Se o PC foi suspenso no meio da execução e só voltou em outro dia, este horário já passou.
    if (dataDe(new Date()) !== dia) throw new Error(`O dia mudou durante a execução (${chave}); nada mais será feito.`);
    let r;
    try {
      r = await sessao();
    } catch (e) {
      if (e.recusado) throw e;
      falhas++;
      const proxima = minutoDe(new Date()) + MINUTOS_ENTRE_TENTATIVAS;
      if (dataDe(new Date()) !== dia || proxima >= limite) {
        throw new Error(clicou
          ? `${e.message.replace(/.$/, '')}. Confira o cartão ponto: nada mais será clicado.`
          : `${e.message.replace(/.$/, '')} (desisti após ${falhas} tentativa(s); nada foi marcado)`);
      }
      log(`Tentativa ${falhas} falhou: ${e.message.replace(/.$/, '')}. Tentando de novo em ${MINUTOS_ENTRE_TENTATIVAS} min (até ${paraHora(limite)}).`);
      await dormir(MINUTOS_ENTRE_TENTATIVAS * 60000);
      continue;
    }
    if (r.marcado) {
      log(r.marcado);
      return true;
    }
    log(ultima
      ? `Saída do dia (fecha a carga de ${config.cargaDiaria}): ${paraHora(r.esperarAte)}. Aguardando com o navegador fechado.`
      : `Volta do intervalo às ${paraHora(r.esperarAte)}. Aguardando com o navegador fechado.`);
    // Depois da espera, uma nova sessão relê o cartão, pois ele pode ter mudado.
    await dormir(new Date().setHours(0, r.esperarAte, 0, 0) - Date.now());
  }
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

let suspensao = null; // início da execução, quando deve suspender ao terminar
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
    const config = lerConfig();
    const inicio = Date.now();
    // Só volta a suspender quando a batida está garantida; se falhou, o computador fica ligado.
    if ((await executar(config)) && config.suspenderAoTerminar) suspensao = inicio;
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

// Depois de marcar (ou falhar), volta a suspender se foi a tarefa que acordou o computador.
if (suspensao) await suspenderSeAcordouSozinho(suspensao, log);
