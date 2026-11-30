# PONTOWEB

Abre a Central do Funcionário, faz login e clica em **Incluir Ponto** nos horários configurados.
Precisa apenas de Node 22+ e Chrome (ou Edge). Não há dependências para instalar.

## Uso

1. Copie `config.exemplo.json` para `config.json` e preencha `url` e `usuario`.
2. `npm run senha`: grava a senha cifrada pelo Windows.
3. `npm run testar`: faz tudo, menos o clique final. Se o Chrome pedir a localização, responda nesta hora.
4. `npm run agendar`: cria a tarefa `PONTOWEB` no Agendador do Windows. Rode de novo se mudar horários ou dias.
5. `npm run desagendar`: remove a tarefa.

`npm start` marca agora, mas só dentro de um horário configurado.
`npm run listar` mostra os botões da tela inicial.

## Regras

- Antes de marcar, abre o Cartão Ponto e lê as batidas de hoje.
- As batidas antes da última seguem `horarios`. A última é marcada quando o dia completa `cargaDiaria`, esperando até `esperaMaximaMinutos` além do último horário.
- Se o cartão já tem a batida daquele horário, não marca de novo. Se falta uma batida anterior, é feriado ou há batida em processamento, não marca.
- Só clica dentro de `toleranciaMinutos` após cada horário (ou após a saída calculada), nos `diasDaSemana`.
- Não marca em `datasSemPonto` (formato `"2026-12-25"`): use para feriados, férias e faltas.
- No máximo um clique por horário. Se o site não confirmar, registra erro e não tenta de novo.
- Com o computador desligado, suspenso ou sem usuário conectado, o horário é perdido.
- Resultado em `registros.log` e imagem da tela em `ultima-tela.png`.

## Outras opções

- `visivel`: `false` roda sem janela.
- `permitirLocalizacao`: `true` deixa o site ler a localização real do computador sem perguntar.
- `carregarImagens`: deve ficar `true`; o botão pode depender do mapa carregar.
