/**
 * MYK9-3835: the show wizard stores the venue as one free-text Location, so
 * `shows.city` / `shows.state` are usually empty. This reads them off the end of
 * that text ("…, Topeka, KS 66601"). It only answers for a recognised US state;
 * anything else stays blank on the printed form rather than guessed.
 */

const US_STATES: Record<string, string> = Object.fromEntries(
  (
    'AL:alabama,AK:alaska,AZ:arizona,AR:arkansas,CA:california,CO:colorado,CT:connecticut,' +
    'DE:delaware,DC:district of columbia,FL:florida,GA:georgia,HI:hawaii,ID:idaho,IL:illinois,' +
    'IN:indiana,IA:iowa,KS:kansas,KY:kentucky,LA:louisiana,ME:maine,MD:maryland,' +
    'MA:massachusetts,MI:michigan,MN:minnesota,MS:mississippi,MO:missouri,MT:montana,' +
    'NE:nebraska,NV:nevada,NH:new hampshire,NJ:new jersey,NM:new mexico,NY:new york,' +
    'NC:north carolina,ND:north dakota,OH:ohio,OK:oklahoma,OR:oregon,PA:pennsylvania,' +
    'RI:rhode island,SC:south carolina,SD:south dakota,TN:tennessee,TX:texas,UT:utah,' +
    'VT:vermont,VA:virginia,WA:washington,WV:west virginia,WI:wisconsin,WY:wyoming'
  )
    .split(',')
    .flatMap(pair => {
      const [code, name] = pair.split(':') as [string, string];
      return [
        [code.toLowerCase(), code],
        [name, code],
      ];
    })
);

const ZIP = /\s+\d{5}(?:-\d{4})?$/;
const COUNTRY = /^(?:usa|u\.s\.a\.|us|u\.s\.|united states(?: of america)?)$/i;

export interface VenueCityState {
  city: string;
  state: string;
}

function stateCode(text: string): string | undefined {
  return US_STATES[text.replace(/\./g, '').trim().toLowerCase()];
}

/** A city name carries no digits; a street line ("123 Main St") does. */
function isCityName(text: string | undefined): text is string {
  return Boolean(text) && !/\d/.test(text as string);
}

export function venueCityState(location: string | null | undefined): VenueCityState | null {
  const parts = (location ?? '')
    .split(/[\r\n,]+/)
    .map(part => part.trim())
    .filter(Boolean);
  if (parts.length && COUNTRY.test(parts[parts.length - 1]!)) parts.pop();

  let last = parts.pop();
  if (!last) return null;
  // "Topeka, KS, 66601": the ZIP sits in a part of its own.
  if (/^\d{5}(?:-\d{4})?$/.test(last)) last = `${parts.pop() ?? ''} ${last}`;

  const hasZip = ZIP.test(last);
  const region = last.replace(ZIP, '').trim();

  const state = stateCode(region);
  if (state) {
    const city = parts[parts.length - 1];
    return isCityName(city) ? { city, state } : null;
  }

  // "Topeka KS 66601", with no comma. The ZIP is what shows these are an address.
  const inline = hasZip ? /^(.*\S)\s+([A-Za-z]{2})$/.exec(region) : null;
  const inlineState = inline ? stateCode(inline[2]!) : undefined;
  return inlineState && isCityName(inline![1]) ? { city: inline![1], state: inlineState } : null;
}
