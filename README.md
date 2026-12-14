# PONTOWEB

Abre a Central do Funcionário, faz login e clica em **Incluir Ponto** nos horários configurados.
Precisa apenas de Node 22+ e Chrome (ou Edge). Não há dependências para instalar.

## Uso

1. Copie `config.exemplo.json` para `config.json` e preencha `url` e `usuario`.
2. `npm run senha`: grava a senha cifrada pelo Windows.
3. `npm run testar`: faz tudo, menos o clique final. Se o Chrome pedir a localização, responda nesta hora.
4. `npm run agendar`: cria a tarefa `PONTOWEB` no Agendador do Windows. Rode de novo se mudar horários ou dias.
5. `npm run desagendar`: remove a tarefa.

`npm start` marca agora, mas só dentro de um horário configurado (na última batida, espera a carga fechar).
`npm run listar` mostra os botões da tela inicial.

## Regras

- Antes de marcar, abre o Cartão Ponto e lê as batidas de hoje.
- As batidas antes da última seguem `horarios`. A última é marcada quando o dia completa `cargaDiaria`, esperando até `esperaMaximaMinutos` além do último horário. Ex.: com 09:00, 11:30 e 12:30 no cartão, sai às 18:00.
- A última batida pode ser iniciada (`npm start`) a qualquer momento dessa espera; o programa aguarda a saída calculada. Se ela já passou há mais de `toleranciaMinutos`, não marca.
- Se o cartão já tem a batida daquele horário, não marca de novo. Se falta uma batida anterior, é feriado ou há batida em processamento, não marca.
- Só clica dentro de `toleranciaMinutos` após cada horário (ou após a saída calculada), nos `diasDaSemana`.
- `variacaoMinutos` (ex.: 5): a cada dia, cada batida varia de 1 a 5 minutos para mais ou para menos, em média zero. A volta do intervalo é sempre a saída real mais o intervalo combinado (1h exata), e a saída final fecha exatamente a `cargaDiaria` (sem variação própria); assim a carga é sempre 8h. A tarefa inicia 5 minutos antes de cada horário (10 antes do último) e espera o minuto sorteado. Use `0` para desligar. Ao mudar, rode `npm run agendar` de novo.
- Não marca em `datasSemPonto` (formato `"2026-12-25"`): use para feriados, férias e faltas.
- Se o site avisar que o local está fora do perímetro da empresa, clica em **Continuar** e anota isso no log. Com qualquer outro aviso (localização simulada, afastamento), não marca.
- Se o site não abrir ou disser "Falha ao conectar com o servidor", recarrega a cada 10 s por até 3 minutos, antes do login.
- No login, marca **Continuar conectado**. Nas próximas execuções o site já abre conectado e o login é pulado ("Sessão continua conectada" no log); só loga de novo quando o site encerrar a sessão. A sessão fica no perfil do navegador do programa (pasta `.perfil`).
- Com o computador em uso, a janela do navegador abre atrás das outras; o programa impede o Chrome de pausar a página nesse caso (antes, o login travava).
- Se uma execução ficar presa (ex.: o computador foi suspenso no meio dela), o próximo horário a encerra e roda normalmente. Ao mudar de versão com essa regra, rode `npm run agendar` de novo.
- No máximo um clique por horário. Se o site não confirmar, não clica de novo: confere o cartão até `tentarPorMinutos`.
- Com o computador **suspenso ou hibernado**, a tarefa acorda o computador no horário, marca e deixa o Windows voltar a dormir. Enquanto roda (inclusive esperando a saída), impede a suspensão.
- Se algo falhar antes do clique (site fora do ar, login, cartão em processamento), tenta de novo a cada 2 minutos por até `tentarPorMinutos` (ex.: 30) depois do horário decidido. Depois de um clique sem confirmação, nunca clica de novo: só confere no cartão se a batida entrou.
- Com `suspenderAoTerminar: true`, ao terminar volta a suspender o computador, mas só se a batida foi marcada (ou já estava no cartão), se foi a tarefa que o acordou. Antes, espera 5 minutos sem uso do teclado e do mouse (por até 15 minutos); se alguém estiver usando o computador, não suspende. O resultado aparece no log ("Suspendendo o computador" ou o motivo de não suspender).
- Com o computador **desligado** ou sem usuário conectado, o horário é perdido. Para não perder, suspenda em vez de desligar.
- Resultado em `registros.log` e imagem da tela em `ultima-tela.png`.

## Outras opções

- `visivel`: `false` roda sem janela.
- `permitirLocalizacao`: `true` deixa o site ler a localização real do computador sem perguntar.
- `carregarImagens`: deve ficar `true`; o botão pode depender do mapa carregar.
