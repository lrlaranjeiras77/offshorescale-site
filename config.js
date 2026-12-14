// Configuração do site. O token de API do CloudKit é público por natureza: ele só identifica o site;
// os dados só são lidos depois do login com o Apple ID do próprio usuário.
// Tokens "site" do CloudKit Console (um por ambiente; equipe CS5LD278V9).
const API_TOKENS = {
  development: 'fb12adc59d0f29f85f76cf32fcc7e426c1e2abbf890557e9d5450c6d80203952',
  production: 'ab6dc8902df66a88a5474f5d5aca667797311f51217e5ae71c6da48c8717fed0',
};
const ENVIRONMENT = new URLSearchParams(location.search).get('ambiente') === 'desenvolvimento' ? 'development' : 'production';

export const CONFIG = {
  containerIdentifier: 'iCloud.app.offshorescale.OffshoreScale',
  apiToken: API_TOKENS[ENVIRONMENT],
  // ?ambiente=desenvolvimento na URL usa o ambiente de testes do CloudKit.
  environment: ENVIRONMENT,
  zoneName: 'OffshoreScaleZone',
  recordType: 'ProfileDocument',
  pollSeconds: 30,
};
