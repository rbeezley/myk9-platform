/**
 * Which numbers myK9 will text: mobile numbers in the United States (and its
 * territories) and Canada (MYK9-3444). Country code +1 also covers Caribbean
 * countries and premium or non-geographic ranges, which cost far more.
 */
const UNSERVED_NANP_AREA_CODES = new Set([
  // Caribbean and Atlantic members of +1
  ...['242', '246', '264', '268', '284', '345', '441', '473', '649', '658', '664'],
  ...['721', '758', '767', '784', '809', '829', '849', '868', '869', '876'],
  // International inbound, personal and premium services
  ...['456', '500', '521', '522', '523', '524', '525', '526', '527', '528', '529'],
  ...['532', '533', '535', '538', '542', '543', '544', '545', '546', '547', '549'],
  ...['550', '552', '553', '554', '556', '566', '569', '577', '578', '588', '589'],
  ...['600', '622', '633', '644', '655', '677', '688', '700', '710', '900'],
  // Toll free
  ...['800', '833', '844', '855', '866', '877', '888'],
]);

export function isServedSmsNumber(e164: string): boolean {
  const match = /^\+1([2-9]\d{2})[2-9]\d{6}$/.exec(e164);
  if (!match) return false;
  const areaCode = match[1];
  // N11 codes (211, 911) are services, not area codes.
  return !areaCode.endsWith('11') && !UNSERVED_NANP_AREA_CODES.has(areaCode);
}
