import { dataDe, paraMinutos } from './horario.js';
import { abrirMenu } from './ponto.js';

// Guarda a resposta que o próprio site recebe ao abrir o Cartão Ponto.
// Deve ser chamada antes de navegar.
export async function observarCartao(chrome) {
  const pedidos = new Set();
  const cartao = { corpo: null };
  chrome.aoEvento('Network.responseReceived', ({ requestId, type, response }) => {
    if (type === 'Preflight' || response.status !== 200) return;
    if (/\/Batidas\/[^/]+\/[^/?]+$/.test(new URL(response.url).pathname)) pedidos.add(requestId);
  });
  chrome.aoEvento('Network.loadingFinished', async ({ requestId }) => {
    if (!pedidos.delete(requestId)) return;
    try {
      const r = await chrome.pagina('Network.getResponseBody', { requestId });
      cartao.corpo = r.base64Encoded ? Buffer.from(r.body, 'base64').toString('utf8') : r.body;
    } catch {
      // Sem corpo, lerCartao acusa tempo esgotado e nada é marcado.
    }
  });
  await chrome.pagina('Network.enable');
  return cartao;
}

// Interpreta o cartão e devolve as batidas de hoje em minutos. Na dúvida, lança erro.
export function batidasDeHoje(corpo, agora = new Date()) {
  const hoje = dataDe(agora);
  const [ano, mes, dia] = hoje.split('-');
  const lista = JSON.parse(corpo)?.lista;
  if (!Array.isArray(lista)) throw new Error('O cartão ponto veio em um formato inesperado.');
  const registro = lista.find((d) => String(d.data).startsWith(hoje) || String(d.data).startsWith(`${dia}/${mes}/${ano}`));
  if (!registro) throw new Error(`O dia ${hoje} não apareceu no cartão ponto.`);
  if (!Array.isArray(registro.batidas)) throw new Error('O dia de hoje veio sem a lista de batidas.');
  if (registro.feriado) throw new Error('O cartão indica feriado hoje.');
  if (registro.registroPendente) throw Object.assign(new Error('Há batida de hoje ainda em processamento no site.'), { pendente: true });

  const valores = registro.batidas.map((b) => String(b.valor ?? '').trim());
  const cheios = valores.filter(Boolean);
  if (valores.slice(0, cheios.length).some((v) => !v)) throw new Error('Falta uma batida no meio do cartão de hoje.');
  const estranho = cheios.find((v) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(v));
  if (estranho) throw new Error(`O cartão de hoje tem "${estranho}" no lugar de um horário.`);
  const minutos = cheios.map(paraMinutos);
  if (minutos.some((m, i) => i && m <= minutos[i - 1])) throw new Error('As batidas de hoje estão fora de ordem.');
  return minutos;
}

export async function lerCartao(pagina, cartao) {
  await abrirMenu(pagina, 'menu-cartao-ponto');
  await pagina.esperar('cartão ponto', async () => ({ ok: cartao.corpo !== null }));
  return batidasDeHoje(cartao.corpo);
}
