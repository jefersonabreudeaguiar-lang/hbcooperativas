# Faturamento de entregas e NF-e

O piloto é uma NF-e de saída modelo 55 da CoopeagriPla para o FME de Placas, no Pará. O DANFE nº 65 associa solicitação de fornecimento, contrato e empenho às mercadorias do faturamento. O relatório operacional mensal e a nota fiscal têm recortes distintos. A seleção para faturar deve seguir as entregas aceitas para a solicitação e o contrato.

## Primeira entrega

A rota `/faturamento` está disponível localmente e pode ser habilitada em um ambiente de teste com `HB_FISCAL_HOMOLOGACAO=1`. A produção da Vercel bloqueia a rota. O responsável seleciona as entregas conferidas ou pagas, verifica o bruto e exporta um rascunho sem validade fiscal. O contador consulta as entregas da cooperativa vinculada à sessão.

O responsável principal pode simular o cadastro e cadastrar o emitente pelo HB. Configure `HB_FOCUS_NFE_TOKEN_MASTER` exclusivamente no servidor do ambiente de teste. O formulário envia o A1 e a senha à Focus mediante autorização do responsável. A API obtém o CNPJ da sessão, consulta a razão social no cadastro do HB e usa `dry_run=1` na simulação. O cadastro efetivo consulta esse CNPJ antes de criar e reconfirma o vínculo após a resposta da Focus. O HB não persiste o certificado, a senha ou a resposta do provedor nesse fluxo. A integração das credenciais de emissão de cada CNPJ permanece pendente.

## Emissão de teste com SEFAZ

### Referências recebidas em dezembro

A NF-e nº 74 documenta a entrada por fixação de preço de cooperado, com CFOP 1.131 nos itens identificados e informações de IBS/CBS. A NF-e nº 81 documenta a saída para o FME e inclui contrato, empenho e solicitação de fornecimento. Esses DANFEs servem para mapear os dois fluxos. As descrições tributárias precisam ser validadas com a orientação fiscal vigente e com o XML autorizado.

O responsável pode gravar contrato e empenho como padrões do contrato selecionado na cooperativa. A solicitação é preenchida para cada faturamento. Uma mudança na legislação exige revisar os parâmetros fiscais vigentes antes de habilitar a emissão em produção.

### Primeiro cenário

Os XMLs recebidos em 10/12/2026 contêm protocolo correspondente à chave, status 100, mesmo CNPJ emitente, modelo 55 e CRT 3. Ambos são documentos de produção usados como referência para o piloto.

- Entrada nº 74. Fixação de preço de cooperado, CFOP 1.131, CST de ICMS 40, oito itens e valor da nota de R$ 15.198,93. PIS e COFINS variam entre os códigos 07 e 08 por produto.
- Saída nº 81. Venda interna ao FME, CFOP 5.101, CST de ICMS 40, 22 itens e valor da nota de R$ 102.820,18. PIS e COFINS usam código 07 nos itens do XML.
- Ambos apresentam CST IBS/CBS 000 e classificação 000001 nos itens lidos. Frete e pagamento constam nos XMLs, mas devem ser conferidos conforme o cenário de cada emissão.

As regras de PIS e COFINS devem ser parametrizadas por operação e produto. Não copiar a classificação de um item para todo o catálogo. Conferir os valores e os vínculos das entregas antes de montar o primeiro envio.

### Conciliação da saída nº 81

A Solicitação de Fornecimento 910/2026, do contrato 49/2026 e empenho 1461/2026, confirma o destinatário da NF-e 81. As 22 linhas da solicitação correspondem às da NF-e em quantidades numéricas, preços unitários e valores, com total de R$ 102.820,18. A banana-da-terra consta em KG na solicitação e DZ na NF-e. O mel de abelha consta em L na solicitação e UN na NF-e. Confirmar as unidades comerciais antes de reutilizar esse modelo. A solicitação comprova os itens pedidos e não identifica as entregas executadas no HB.

Em 10/12/2026, o responsável pelo projeto dispensou o contato com o FME para continuar a preparação técnica. O recebimento e as unidades permanecem sem confirmação externa. A NF-e 81 é uma referência histórica já emitida.

Use **Conferir XML de uma nota anterior** para inspecionar os modelos de entrada e saída no navegador. A leitura confere CNPJ, tipo e chave do protocolo no documento recebido. A análise do XML não substitui consulta de situação na SEFAZ nem aprova as regras fiscais.

O serviço de envio já pode reservar atomicamente uma referência de teste para o mesmo conjunto de entregas. A ligação desse serviço à tela depende dos perfis fiscais aprovados e da validação de entregas sobrepostas entre lotes.

Usar a CoopeagriPla como emitente real, um destinatário de teste conforme as exigências do integrador e um único produto fictício em quantidade pequena. A NF-e nº 65 serve como referência visual. Seu XML, sua numeração e os dados do contrato não são necessários para este cenário.

O responsável legal cadastra o CNPJ na Focus NFe, confirma a inscrição estadual e a habilitação para NF-e no Pará, instala o A1 diretamente no painel do integrador e habilita NF-e em homologação. O token de homologação é configurado como segredo do servidor. O contador confirma a regra fiscal do único item. A autorização, a consulta pela mesma referência, o download dos documentos de teste e a leitura pelo perfil do contador são os critérios de aceite.

Para o item de referência, o DANFE classifica abóbora em 0709.93.00 e indica CFOP 5.101 e CST 040. O CFOP 5.101 corresponde a venda de produção do estabelecimento. O tratamento da produção de cooperados e o enquadramento no benefício devem ser confirmados conforme a origem da mercadoria, regime do emitente e operação. As regras de pagamento e conciliação do HB Créditos ficam separadas da configuração fiscal e da assinatura do XML.

[Cadastro do emitente e credenciais de teste](https://doc.focusnfe.com.br/docs/como-cadastrar-uma-empresa)

### Integração e evolução

1. Confirmar o credenciamento do estabelecimento e o certificado ICP-Brasil. Para uma fase posterior de comparação com faturamento real, usar um XML autorizado recebido por canal privado.
2. Validar NCM, unidade, CFOP, situação tributária, benefícios e campos aplicáveis da reforma tributária com o contador. Confirmar com o FME o momento da emissão, as referências e o termo de recebimento.
3. Cadastrar o emissor na Focus NFe como integrador do piloto. O adaptador de servidor já fixa o endereço de homologação e permite enviar e consultar uma referência fiscal. Conectar o adaptador ao fluxo somente após configurar credenciais no servidor, associar o cadastro fiscal ao CNPJ e restringir a transmissão a usuários autorizados pela cooperativa.
4. Persistir os rascunhos e vincular as entregas de forma transacional. Registrar submissão, rejeição e autorização. Consultar o status após respostas inconclusivas antes de repetir a transmissão. Arquivar XML, protocolo e DANFE por CNPJ.
5. Testar autorização e rejeição reais em homologação, coexistência com o emissor atual, cancelamento, isolamento entre cooperativas e bloqueio de emissão pelo contador. Disponibilizar ao contador consulta e exportação dos documentos já vinculados.

[Requisitos oficiais de emissão](https://www.nfe.fazenda.gov.br/portal/perguntasFrequentes.aspx?AspxAutoDetectCookieSupport=1&tipoConteudo=4figqHYhYho%3D)

[Serviços de homologação da NF-e](https://hom.nfe.fazenda.gov.br/portal/webServices.aspx?AspxAutoDetectCookieSupport=1)

[Notas técnicas vigentes](https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?AspxAutoDetectCookieSupport=&AspxAutoDetectCookieSupport=1&tipoConteudo=04BIflQt1aY%3D)

[Operações de homologação da Focus NFe](https://doc.focusnfe.com.br/docs/operacoes-disponiveis-na-api)
## Conferência dos itens e reserva de entregas

O rascunho fiscal inclui os itens no formato da Focus quando os valores conferidos
e os perfis permitem o cálculo. O agrupamento preserva produto, unidade e preço
unitário. O cálculo atual cobre IBS/CBS integral (000/000001), ICMS CST 40 e
PIS/COFINS CST 07 ou 08. Com um XML de produção da mesma contraparte e
operação, o rascunho compara CRT e UF com o cadastro do emitente na Focus,
determina o destino pelas UFs e confere o CFOP dos itens. A natureza,
finalidade, presença e indicador de consumidor vêm do XML selecionado
como referência. O responsável confirma as condições na tela. O rascunho
atual cobre modalidade sem transporte, transferência bancária ou carteira
digital e operação sem pagamento.

A migração `hb_fiscal_reservar_entregas` protege o conjunto inteiro antes de
transmitir. Entrada é reservada por CNPJ, cooperado e entrega. Saída é reservada
por CNPJ e entrega. Um lote sobreposto perde a reserva inteira. Uma repetição
exata mantém a mesma referência. Uma reserva permanece após erro ou resultado
incerto, para permitir conciliação antes de reconsiderar o envio.

Em 10/12/2026, a migração foi aplicada no Supabase de homologação. Os quatro
envios anteriores vinculados a entregas foram incluídos na reserva. Para
vincular uma NF-e externa, o responsável principal importa o XML, seleciona
as entregas correspondentes e usa **Vincular entregas à NF-e externa**.
O servidor compara chave, emitente, contraparte, operação e itens com a
seleção recalculada. O vínculo registra a declaração do responsável.
A verificação de assinatura e de situação atual na SEFAZ depende de
consulta fiscal independente. O envio continua limitado ao piloto.

## Validação com dados fictícios

O próximo ciclo usa exclusivamente dados fictícios. Até janeiro de 2027,
não usar entregas reais em testes. O roteiro automatizado
`scripts/test-faturamento-homologacao.ts` cobre entrada e saída com múltiplos
produtos, preços distintos para o mesmo produto, alíquotas sem vigência,
resposta perdida após a aceitação simulada, recuperação do XML fictício e
bloqueio das rotas fiscais em produção.

O retorno autorizado permite arquivar XML e DANFE no espaço privado da
cooperativa. O download reaproveita os bytes arquivados e tenta novamente
na Focus se a cópia ainda estiver pendente. A conferência do XML compara
cada grupo de produto, unidade, preço e valor com as entregas.

As respostas simuladas validam o comportamento do HB. A homologação da
SEFAZ pela Focus exige um CNPJ real e um certificado A1 válido, conforme
a [documentação da Focus](https://doc.focusnfe.com.br/docs/como-cadastrar-uma-empresa).
Até janeiro de 2027, este ciclo não utiliza esses dados em novos testes.

## Liberação da primeira operação

1. A partir de janeiro de 2027, selecionar uma entrega conferida e ainda
   sem NF-e. Confirmar contrato, contraparte, forma de pagamento e regra
   fiscal vigente na data da emissão.
2. Validar o roteiro com um provedor simulado e comparar no XML de teste as quantidades,
   unidades, preços, valores por item, total, IBS e CBS. Confirmar que a
   cópia privada abre e que uma nova tentativa recupera a mesma referência.
3. Antes da primeira emissão oficial, configurar credencial, série e
   próximo número de produção do CNPJ. Aplicar a reserva no banco de
   produção e conferir seus vínculos com notas já emitidas.
4. Validar na implantação que só o responsável principal pode emitir e
   que o contador pode acessar apenas o arquivo da cooperativa vinculada.
   Liberar a primeira transmissão oficial somente após essas verificações.
   Após autorizar, comparar o XML oficial com a seleção e arquivar XML e DANFE.

## Configuração da numeração oficial

As migrações `hb_fiscal_reservar_entregas` e
`hb_fiscal_configuracao_producao` devem ser aplicadas em ordem. No painel
de configuração fiscal, **Consultar série e numeração de produção**
mostra a série e o próximo número que a Focus informa para o CNPJ da
sessão do responsável principal. A consulta não altera a Focus. O token
de produção não é devolvido ao navegador.

O operador cadastra a configuração pelo servidor em
`hb_fiscal_numeracao`, com o CNPJ do emitente, ambiente `producao`,
a série conferida e o primeiro número autorizado para o HB.
Deixe `liberada_em` nula durante a preparação. A data de 1º de janeiro
de 2027, no horário de Fortaleza, é o limite mínimo. Depois dessa data,
o banco ainda exige liberação explícita por CNPJ.

Para uma nova reserva, o servidor fornece a numeração atual consultada na
Focus. A reserva usa uma transação por CNPJ e ambiente. Uma tentativa
idêntica retorna o número reservado para consulta. Alterar o conteúdo
da mesma referência, repetir série e número ou reaproveitar entregas de
outro lote gera conflito. A transação preserva o lote inteiro em caso de
conflito. O HB não incrementa nem reconfigura a numeração da Focus.

Em 11/12/2026, as asserções de `scripts/test-faturamento-numeracao.sql`
passaram em PostgreSQL local e no Supabase de homologação. O teste foi
revertido. O envio oficial ainda está desabilitado nas rotas do HB.

O fluxo numerado de simulação calcula a impressão digital do conteúdo,
reserva entregas, série e número em conjunto e só transmite quando a
reserva é nova e o provedor confirma que a referência ainda não existe.
Após um resultado incerto, a repetição consulta a referência original.
Uma autorização só é aceita quando CNPJ, referência, série e número
coincidem. Os testes passaram para entrada e saída com PostgreSQL isolado
e provedor fiscal simulado.

O serviço `emitirNfeProducao` liga o fluxo numerado ao domínio oficial da
Focus, usando o token de produção do CNPJ da sessão. A função exige
ambiente de produção, responsável principal, data a partir de 01/01/2027
em Fortaleza, a configuração de servidor `HB_FISCAL_PRODUCAO=1` e a
liberação do CNPJ no banco. A rota de conferência usa o serviço somente
em produção após essa data. A primeira emissão exige
`HB_FISCAL_PRIMEIRA_NFE_CNPJ`, `HB_FISCAL_PRIMEIRA_NFE_DATA` em ISO com
fuso horário e `HB_FISCAL_PRIMEIRA_NFE_HASH` igual ao código da prévia
aprovada. O histórico oficial só é disponibilizado com
`HB_FISCAL_ARQUIVO_OFICIAL=1` e lê as cópias arquivadas por CNPJ.

Na primeira emissão com entrega real, a partir de janeiro de 2027, selecione
uma operação confirmada e ainda sem nota em produção e preserve o registro
da seleção e da conferência antes de autorizar o envio oficial. Após
autorização, compare o XML com o rascunho e registre o resultado da
consulta com o perfil do contador. A comparação automatizada inclui
ambiente, destinatário, itens, total e IBS/CBS quando existe prévia fiscal.
Até janeiro de 2027 esse roteiro é exercitado com respostas fictícias.

## Conferência de produção em 11/12/2026

As duas migrações fiscais foram aplicadas no Supabase oficial
(`20261211140509` e `20261211140525` no registro remoto).
As três tabelas estão com RLS ativa. Não há CNPJ liberado nem reserva
de lote de produção.

O painel da Focus mostra certificado válido até 08/09/2027, token de
produção preenchido e série 1 com próximo número 1. O XML oficial da
NF-e 81 confirma uso da série 1 pelo mesmo emitente. A consulta autenticada
feita a partir do terminal confirmou a aceitação da credencial e retornou
série 1, próximo número 1. O token foi informado localmente em campo oculto.
Antes de
definir o próximo número, conciliar toda a numeração já usada nessa
série, incluindo autorizações, cancelamentos e inutilizações. O painel
também indicava 22 dias restantes no período de teste da conta.
Nenhuma configuração foi alterada na Focus e não houve implantação.

### Antecipação para janeiro de 2027

A janela foi antecipada para 01/01/2027 às 00h em Fortaleza, para a
primeira venda direta da cooperativa. O banco oficial registrou a
migração como `20261211141935`. Nenhum emitente está liberado.
Antes de aprovar a venda, identificar comprador, entrega conferida,
itens, preços e condição de pagamento. Apurar a última numeração
usada no emissor anterior e quaisquer faixas posteriores já inutilizadas.
Guardar a referência do registro que sustenta o número inicial da Focus.
