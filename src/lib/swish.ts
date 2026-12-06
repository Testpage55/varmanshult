/** Swish-QR-payload: C{swishnummer};{belopp};{meddelande};0 */
export function buildSwishPayload(amount: number, message: string): string {
  const number = (import.meta.env.VITE_SWISH_NUMBER as string | undefined) || '1231234567';
  return `C${number};${amount.toFixed(2)};${message.replace(/;/g, ',')};0`;
}

export const swishNumber = (import.meta.env.VITE_SWISH_NUMBER as string | undefined) || '123 123 45 67';
