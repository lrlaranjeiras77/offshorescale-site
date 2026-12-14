// Configuração do site. O token de API do CloudKit é público por natureza: ele só identifica o site;
// os dados só são lidos depois do login com o Apple ID do próprio usuário.
export const CONFIG = {
  containerIdentifier: 'iCloud.app.offshorescale.OffshoreScale',
  apiToken: '', // preencher com o token "Site" criado no CloudKit Console
  // ?ambiente=desenvolvimento na URL usa o ambiente de testes do CloudKit.
  environment: new URLSearchParams(location.search).get('ambiente') === 'desenvolvimento' ? 'development' : 'production',
  zoneName: 'OffshoreScaleZone',
  recordType: 'ProfileDocument',
  pollSeconds: 30,
};
