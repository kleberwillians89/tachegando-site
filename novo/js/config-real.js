/* Configure apenas na versão Preview antes de ativar em produção.
 * SUPABASE_PUBLISHABLE_KEY é pública; NUNCA use sb_secret_ ou service_role.
 * O site atual continua no modo protótipo até a ativação autorizada.
 */
window.TCRealConfig = Object.freeze({
  enabled: true,
  supabaseUrl: 'https://vhnkezwjknwpddqhlnfk.supabase.co',
  publishableKey: 'sb_publishable_s_VPZ1wyZIbsxZ6re6s_5Q_ZIH4ER9V',
  confirmationUrl: 'https://tachegandoapp.com.br/app/',
  recoveryUrl: 'https://tachegandoapp.com.br/recuperar',
  vapidPublicKey: 'BFzLuTIc6cPLsXHKufHXxDEsD9kNQoiJqD0jTYRmXjDMtUNMA2cFc6MQj6RFUTVws9TUj8xOiruFSJ58BpIMKA8'
});