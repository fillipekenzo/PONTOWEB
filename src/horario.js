export const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];

const dois = (n) => String(n).padStart(2, '0');
export const paraMinutos = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
export const paraHora = (m) => `${dois(Math.floor(m / 60))}:${dois(m % 60)}`;
export const dataDe = (d) => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
export const minutoDe = (d) => d.getHours() * 60 + d.getMinutes();

// Devolve { chave, indice } quando agora é um horário permitido, ou { motivo } quando não é.
export function horarioAtual(config, agora = new Date()) {
  const data = dataDe(agora);
  if (!config.diasDaSemana.includes(DIAS[agora.getDay()])) return { motivo: 'hoje não está em "diasDaSemana"' };
  if (config.datasSemPonto.includes(data)) return { motivo: `${data} está em "datasSemPonto"` };
  const indice = config.horarios.findIndex((h) => {
    const atraso = minutoDe(agora) - paraMinutos(h);
    return atraso >= 0 && atraso < config.toleranciaMinutos;
  });
  return indice < 0 ? { motivo: 'fora dos horários configurados' } : { chave: `${data} ${config.horarios[indice]}`, indice };
}

// Minutos dos períodos já fechados (entrada + saída).
export function minutosTrabalhados(batidas) {
  let total = 0;
  for (let i = 1; i < batidas.length; i += 2) total += batidas[i] - batidas[i - 1];
  return total;
}

// Decide, pelas batidas do cartão, o que fazer no horário de posição `indice`.
// Devolve { pular } ou { aPartirDe, ate } em minutos do dia.
export function decidir(config, indice, batidas) {
  if (batidas.length > indice) return { pular: `o cartão já tem ${batidas.length} batida(s)` };
  if (batidas.length < indice) {
    throw new Error(`O cartão tem ${batidas.length} batida(s) e deveria ter ${indice}. Nada foi marcado; ajuste o ponto manualmente.`);
  }
  const previsto = paraMinutos(config.horarios[indice]);
  if (indice < config.horarios.length - 1) return { aPartirDe: previsto, ate: previsto + config.toleranciaMinutos };

  // Última batida: sai quando completar a carga diária.
  const aPartirDe = batidas.at(-1) + paraMinutos(config.cargaDiaria) - minutosTrabalhados(batidas);
  if (aPartirDe - previsto > config.esperaMaximaMinutos) {
    throw new Error(`A carga só fecharia às ${paraHora(aPartirDe)}, além de "esperaMaximaMinutos". Nada foi marcado.`);
  }
  if (aPartirDe >= 1440) throw new Error('A carga só fecharia depois da meia-noite. Nada foi marcado.');
  return { aPartirDe, ate: Math.max(aPartirDe, previsto) + config.toleranciaMinutos };
}
