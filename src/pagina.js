// Ações na página: esperar, digitar, clicar e listar botões.
export const dormir = (ms) => new Promise((r) => setTimeout(r, Math.max(0, ms)));

// Executada dentro da página.
function procurar(alvo) {
  const visivel = (e) => {
    const r = e.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden';
  };
  const limpo = (s) => (s ?? '').replace(/\s+/g, ' ').trim().toLowerCase();
  let achados;
  if (alvo.texto) {
    const iguais = [...document.querySelectorAll('body *')].filter(
      (e) => !/^(SCRIPT|STYLE)$/.test(e.tagName) && limpo(e.innerText) === limpo(alvo.texto));
    achados = iguais.filter((e) => !iguais.some((o) => o !== e && e.contains(o)));
  } else if (alvo.id) {
    const id = CSS.escape(alvo.id);
    achados = [...document.querySelectorAll(`#${id}`)];
    if (!achados.length) achados = [...document.querySelectorAll(`[data-testid="${id}"]`)];
  } else {
    achados = [...document.querySelectorAll(alvo.seletor)];
  }
  achados = achados.filter(visivel);
  if (!achados.length) return { estado: 'não encontrado' };
  if (achados.length > 1 && !alvo.indice)
    return { estado: `${achados.length} elementos encontrados; use "id" ou "indice" (1 a ${achados.length})` };
  const e = achados[(alvo.indice ?? 1) - 1];
  if (!e) return { estado: `só há ${achados.length} elemento(s)` };
  if (e.closest('[aria-disabled="true"], :disabled')) return { estado: 'desabilitado' };
  e.scrollIntoView({ block: 'center', behavior: 'instant' });
  const r = e.getBoundingClientRect();
  const x = r.x + r.width / 2;
  const y = r.y + r.height / 2;
  const topo = document.elementFromPoint(x, y);
  if (!topo || !(e.contains(topo) || topo.contains(e))) return { estado: 'coberto por outro elemento' };
  return { estado: 'ok', x, y };
}

// Executada dentro da página.
function listarNaPagina() {
  const saida = [];
  for (const e of document.querySelectorAll('[tabindex="0"], button, a[href], input, [role=button]')) {
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    saida.push({
      id: e.id || e.dataset.testid || e.querySelector('[id]')?.id || '',
      texto: (e.innerText || e.placeholder || '').replace(/[-]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60),
    });
  }
  return saida.filter((i) => i.id || i.texto);
}

export class Pagina {
  constructor(chrome, limiteMs) {
    this.cdp = chrome.pagina;
    this.limiteMs = limiteMs;
  }

  async avaliar(fn, ...args) {
    const r = await this.cdp('Runtime.evaluate', {
      expression: `(${fn})(...${JSON.stringify(args)})`,
      returnByValue: true,
    });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  }

  // Tenta de novo por até 2 minutos: ao acordar da suspensão, a rede demora a voltar.
  async ir(url, limiteMs = Math.max(this.limiteMs, 120000)) {
    const fim = Date.now() + limiteMs;
    for (;;) {
      const r = await this.cdp('Page.navigate', { url });
      if (!r.errorText) return;
      if (Date.now() >= fim) throw new Error(`Não foi possível abrir ${url}: ${r.errorText}`);
      await dormir(3000);
    }
  }

  async esperar(descricao, condicao, limiteMs = this.limiteMs) {
    const fim = Date.now() + limiteMs;
    let estado;
    do {
      const r = await condicao();
      if (r.ok) return r;
      estado = r.estado;
      await dormir(250);
    } while (Date.now() < fim);
    throw new Error(`Tempo esgotado em ${descricao}${estado ? `: ${estado}` : ''}`);
  }

  async clicar(alvo, antesDoClique) {
    const nome = alvo.texto ?? alvo.id ?? alvo.seletor;
    let anterior;
    // Só clica quando o elemento está na mesma posição em duas leituras (fim de animação).
    const { x, y } = await this.esperar(`"${nome}"`, async () => {
      const r = await this.avaliar(procurar, alvo);
      const parado = r.estado === 'ok' && anterior?.x === r.x && anterior?.y === r.y;
      anterior = r;
      return { ...r, ok: parado, estado: r.estado === 'ok' ? 'em movimento' : r.estado };
    });
    antesDoClique?.();
    const mouse = (type, extra) => this.cdp('Input.dispatchMouseEvent', { type, x, y, ...extra });
    await mouse('mouseMoved');
    await mouse('mousePressed', { button: 'left', clickCount: 1 });
    await mouse('mouseReleased', { button: 'left', clickCount: 1 });
  }

  async digitar(id, valor) {
    await this.clicar({ id });
    await this.avaliar((i) => {
      const campo = document.getElementById(i);
      campo.focus();
      campo.select();
    }, id);
    await this.cdp('Input.insertText', { text: valor });
  }

  existe(id) {
    return this.avaliar((i) => !!document.getElementById(i)?.getBoundingClientRect().width, id);
  }

  textoDe(id) {
    return this.avaliar((i) => (document.getElementById(i)?.innerText ?? '').replace(/\s+/g, ' ').trim(), id);
  }

  listar() {
    return this.avaliar(listarNaPagina);
  }

  texto() {
    return this.avaliar(() => document.body.innerText.replace(/[-]/g, '').replace(/\s+/g, ' ').trim());
  }

  async foto() {
    return Buffer.from((await this.cdp('Page.captureScreenshot')).data, 'base64');
  }
}
