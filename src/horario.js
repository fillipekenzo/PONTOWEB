import { createHash } from 'node:crypto';

export const DIAS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];

const dois = (n) => String(n).padStart(2, '0');
export const paraMinutos = (h) => Number(h.slice(0, 2)) * 60 + Number(h.slice(3, 5));
export const paraHora = (m) => `${dois(Math.floor(m / 60))}:${dois(m % 60)}`;
export const dataDe = (d) => `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`;
export const minutoDe = (d) => d.getHours() * 60 + d.getMinutes();

// Variação do dia para o horário de posição `indice`: de 1 a "variacaoMinutos" minutos, para mais ou para menos.
// Sorteada a partir da data, então é a mesma se o programa rodar de novo no mesmo dia. Em média, dá zero.
export function variacao(config, data, indice) {
  const limite = config.variacaoMinutos ?? 0;
  if (!limite) return 0;
  const sorteio = createHash('sha256').update(`${config.usuario}|${data}|${indice}`).digest();
  const minutos = 1 + (sorteio.readUInt32BE(0) % limite);
  return sorteio[4] & 1 ? minutos : -minutos;
}

// Quantos minutos antes do horário o programa pode começar. A última batida acompanha a entrada
// (até "variacaoMinutos" mais cedo); a folga dobrada também cobre ajustes manuais no cartão.
export const antecedencia = (config, indice) => (config.variacaoMinutos ?? 0) * (indice === config.horarios.length - 1 ? 2 : 1);

// Devolve { chave, indice } quando agora é um horário permitido, ou { motivo } quando não é.
export function horarioAtual(config, agora = new Date()) {
  const data = dataDe(agora);
  if (!config.diasDaSemana.includes(DIAS[agora.getDay()])) return { motivo: 'hoje não está em "diasDaSemana"', semPonto: true };
  if (config.datasSemPonto.includes(data)) return { motivo: `${data} está em "datasSemPonto"`, semPonto: true };
  const indice = config.horarios.findIndex((h, i) => {
    const atraso = minutoDe(agora) - paraMinutos(h);
    // A última batida depende da carga: aceita iniciar até o fim da espera; decidir() define o minuto do clique.
    const espera = i === config.horarios.length - 1 ? config.esperaMaximaMinutos : 0;
    return atraso >= -antecedencia(config, i) && atraso < espera + (config.variacaoMinutos ?? 0) + config.toleranciaMinutos;
  });
  return indice < 0 ? { motivo: 'fora dos horários configurados' } : { chave: `${data} ${config.horarios[indice]}`, indice };
}

// Por quantos minutos depois do horário decidido ainda pode clicar (e continuar tentando).
export const janelaDeClique = (config) => Math.max(config.toleranciaMinutos, config.tentarPorMinutos ?? 0);

// Minutos dos períodos já fechados (entrada + saída).
export function minutosTrabalhados(batidas) {
  let total = 0;
  for (let i = 1; i < batidas.length; i += 2) total += batidas[i] - batidas[i - 1];
  return total;
}

// A volta de intervalo e a saída final dependem das batidas anteriores; as outras só do sorteio.
export const dependeDoCartao = (config, indice) => indice === config.horarios.length - 1 || (indice > 0 && indice % 2 === 0);

// Minuto sorteado para o horário de posição `indice` em `data` (sem considerar o cartão).
export const minutoSorteado = (config, data, indice) => paraMinutos(config.horarios[indice]) + variacao(config, data, indice);

// Decide, pelas batidas do cartão, o que fazer no horário de posição `indice` em `data`.
// Devolve { pular } ou { aPartirDe, ate } em minutos do dia.
export function decidir(config, indice, batidas, data) {
  if (batidas.length > indice) return { pular: `o cartão já tem ${batidas.length} batida(s)` };
  if (batidas.length < indice) {
    throw new Error(`O cartão tem ${batidas.length} batida(s) e deveria ter ${indice}. Nada foi marcado; ajuste o ponto manualmente.`);
  }
  const previsto = paraMinutos(config.horarios[indice]);
  if (indice < config.horarios.length - 1) {
    // Volta de intervalo: exatamente o intervalo combinado (ex.: 1h de almoço) após a saída real.
    // Assim acompanha a variação da saída e a carga do dia fica na média.
    const alvo = dependeDoCartao(config, indice)
      ? batidas.at(-1) + previsto - paraMinutos(config.horarios[indice - 1])
      : minutoSorteado(config, data, indice);
    if (alvo - previsto > config.esperaMaximaMinutos) {
      throw new Error(`A volta do intervalo só seria às ${paraHora(alvo)}, além de "esperaMaximaMinutos". Nada foi marcado.`);
    }
    return { aPartirDe: alvo, ate: alvo + janelaDeClique(config) };
  }

  // Última batida: sai exatamente quando completar a carga diária (sem variação própria;
  // ela já acompanha a variação da entrada, então a carga do dia é sempre a combinada).
  const aPartirDe = batidas.at(-1) + paraMinutos(config.cargaDiaria) - minutosTrabalhados(batidas);
  if (aPartirDe - previsto > config.esperaMaximaMinutos) {
    throw new Error(`A carga só fecharia às ${paraHora(aPartirDe)}, além de "esperaMaximaMinutos". Nada foi marcado.`);
  }
  if (aPartirDe >= 1440) throw new Error('A carga só fecharia depois da meia-noite. Nada foi marcado.');
  return { aPartirDe, ate: Math.max(aPartirDe, previsto - antecedencia(config, indice)) + janelaDeClique(config) };
}
