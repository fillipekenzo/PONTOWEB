const BOTAO = 'localizacao-incluir-ponto';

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

// Clica uma única vez e só considera sucesso se o site confirmar.
export async function incluirPonto(pagina, antesDoClique) {
  await pagina.clicar({ id: BOTAO }, antesDoClique);
  const r = await pagina.esperar('confirmação do site (confira o cartão ponto antes de tentar de novo)', async () => {
    for (const id of ['localizacao-sucesso', 'localizacao-erro', 'localizacao-erro-justificativa']) {
      if (await pagina.existe(id)) return { ok: true, id };
    }
    return { ok: false };
  });
  const mensagem = await pagina.textoDe(r.id);
  if (r.id !== 'localizacao-sucesso') throw new Error(`O site recusou: ${mensagem}`);
  return mensagem;
}
