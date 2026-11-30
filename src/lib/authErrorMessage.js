// Keep provider/transport errors readable in the Spanish sign-in screens.
const messages = {
  invalid_credentials: 'El correo o la contraseña son incorrectos.',
  email_not_confirmed: 'Confirmá tu correo electrónico antes de ingresar. Revisá también la carpeta de correo no deseado.',
  email_exists: 'Ya existe una cuenta con ese correo. Iniciá sesión o recuperá tu contraseña.',
  user_already_exists: 'Ya existe una cuenta con ese correo. Iniciá sesión o recuperá tu contraseña.',
  signup_disabled: 'El registro de usuarios no está disponible. Contactá al administrador.',
  email_address_invalid: 'Ingresá un correo electrónico válido.',
  email_address_not_authorized: 'No se pudo enviar el correo de confirmación. Contactá al administrador.',
  weak_password: 'La contraseña no cumple los requisitos de seguridad. Elegí una más larga y segura.',
  same_password: 'La nueva contraseña debe ser diferente de la anterior.',
  over_email_send_rate_limit: 'Se alcanzó el límite de envío de correos. Esperá antes de volver a intentarlo o contactá al administrador.',
  over_request_rate_limit: 'Se realizaron demasiados intentos. Esperá unos minutos antes de volver a intentar.',
  otp_expired: 'El enlace de confirmación venció o ya fue utilizado. Solicitá uno nuevo.',
  provider_disabled: 'Este método de ingreso no está disponible. Usá tu correo y contraseña.',
};

export function authErrorMessage(error, fallback) {
  if (messages[error?.code]) return messages[error.code];
  const message = String(error?.message || '');
  if (/invalid login credentials/i.test(message)) return messages.invalid_credentials;
  if (/email not confirmed/i.test(message)) return messages.email_not_confirmed;
  if (/email rate limit exceeded/i.test(message)) return messages.over_email_send_rate_limit;
  if (error?.status === 429) return messages.over_request_rate_limit;
  if (/failed to fetch|network|load failed/i.test(message)) return 'No se pudo conectar. Revisá tu conexión a internet y volvé a intentar.';
  return fallback;
}
