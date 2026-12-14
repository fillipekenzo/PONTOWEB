import { dormir } from './pagina.js';

const BOTAO = 'localizacao-incluir-ponto';
const AVISO = 'modal-inclusao-ponto-suspeita-mensagem';
const CONTINUAR = 'modal-inclusao-ponto-suspeita-botao-concluir';
const FORA_DO_PERIMETRO = /local não permitido pela sua empresa/i;

const MENUS = ['menu-hamburguer', 'menu-cartao-ponto', 'menu-incluir-ponto'];

// Abre o site até aparecer a tela de login ou, se a sessão continua conectada, o menu.
// Devolve true quando já está conectado. Se o site não conectar ao servidor, recarrega e tenta de novo
// por até `limiteMs`. Acontece antes de qualquer clique no ponto, então não há risco de marcar duas vezes.
export async function abrirLogin(pagina, url, aoFalhar, limiteMs = 3 * 60000) {
  const fim = Date.now() + limiteMs;
  for (let tentativa = 1; ; tentativa++) {
    try {
      await pagina.ir(url, Math.max(fim - Date.now(), 5000));
      const { conectado } = await pagina.esperar('carregar a tela de login', async () => {
        if (await pagina.existe('login-senha')) return { ok: true, conectado: false };
        for (const id of MENUS) if (await pagina.existe(id)) return { ok: true, conectado: true };
        if (/falha ao conectar/i.test(await pagina.texto())) throw new Error('o site não conectou ao servidor');
        return { ok: false };
      }, 30000);
      return conectado;
    } catch (e) {
      if (Date.now() + 10000 >= fim) throw new Error(`A tela de login não carregou em ${tentativa} tentativa(s): ${e.message}`);
      aoFalhar(`Tentativa ${tentativa} de abrir o site falhou (${e.message}). Tentando de novo em 10 s.`);
      await dormir(10000);
    }
  }
}

// Marca "Continuar conectado" na tela de login (ícone FontAwesome U+F096 desmarcado, U+F046 marcado),
// para as próximas execuções já abrirem conectadas. Devolve false se não conseguiu marcar.
export async function continuarConectado(pagina) {
  const marcado = () => pagina.avaliar(() => {
    const rotulo = [...document.querySelectorAll('div')].find((e) => !e.children.length && e.innerText.trim() === 'Continuar conectado');
    return rotulo?.previousElementSibling?.innerText === '';
  });
  if (await marcado()) return true;
  await pagina.clicar({ texto: 'Continuar conectado' });
  for (let i = 0; i < 8; i++) {
    if (await marcado()) return true;
    await dormir(250);
  }
  return false;
}

export async function abrirMenu(pagina, item) {
  await pagina.esperar('menu', async () => ({
    ok: (await pagina.existe(item)) || (await pagina.existe('menu-hamburguer')),
  }));
  if (!(await pagina.existe(item))) await pagina.clicar({ id: 'menu-hamburguer' });
  await pagina.clicar({ id: item });
}

// Vai até a tela Incluir Ponto e espera o botão ficar pronto, sem clicar nele.
export async function prepararPonto(pagina) {
  await abrirMenu(pagina, 'menu-incluir-ponto');

  let novaInclusao = false;
  await pagina.esperar('botão Incluir Ponto', async () => {
    for (const id of ['localizacao-mensagem-dispositivo-restrito', 'localizacao-mensagem-erro', 'localizacao-erro']) {
      if (await pagina.existe(id)) throw new Error(`O site recusou: ${await pagina.textoDe(id)}`);
    }
    if (await pagina.existe(BOTAO)) {
      const estado = await pagina.textoDe(BOTAO);
      return { ok: estado === 'Incluir Ponto', estado };
    }
    if (!novaInclusao && (await pagina.existe('botao-nova-inclusao'))) {
      novaInclusao = true;
      await pagina.clicar({ id: 'botao-nova-inclusao' });
    }
    return { ok: false, estado: 'botão não apareceu (pode haver um aviso na tela)' };
  });
}

// Inclui uma única vez e só considera sucesso se o site confirmar.
// Se o site avisar que está fora do perímetro, clica em Continuar. Qualquer outro aviso interrompe.
export async function incluirPonto(pagina, antesDoClique) {
  await pagina.clicar({ id: BOTAO }, antesDoClique);
  const esperarResposta = (...ids) => pagina.esperar('confirmação do site (confira o cartão ponto antes de tentar de novo)', async () => {
    for (const id of ['localizacao-sucesso', 'localizacao-erro', 'localizacao-erro-justificativa', ...ids]) {
      if (await pagina.existe(id)) return { ok: true, id };
    }
    return { ok: false };
  });
  let { id } = await esperarResposta(AVISO);
  const foraDoPerimetro = id === AVISO;
  if (foraDoPerimetro) {
    const aviso = await pagina.textoDe(AVISO);
    if (!FORA_DO_PERIMETRO.test(aviso)) throw Object.assign(new Error(`O site pediu confirmação e nada foi marcado: ${aviso}`), { recusado: true });
    await pagina.clicar({ id: CONTINUAR });
    ({ id } = await esperarResposta());
  }
  const mensagem = await pagina.textoDe(id);
  if (id !== 'localizacao-sucesso') throw Object.assign(new Error(`O site recusou: ${mensagem}`), { recusado: true });
  return foraDoPerimetro ? `${mensagem} (fora do perímetro da empresa)` : mensagem;
}
