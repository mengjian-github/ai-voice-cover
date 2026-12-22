// The words the site's own code writes, in every language the site serves.
//
// Page copy lives in content/*.json. Everything else a visitor reads comes
// from here: a tool's labels, buttons, placeholders, progress and result
// states, error messages and their fixes, aria-labels, the header's and the
// footer's own words. A component never writes a sentence inline.
//
// How a page uses it: the page (a server component) knows its language
// (the resolved locale's code, or siteConfig.language) and passes
// `uiStringsFor(language)` to its "use client" tool as a prop; the tool
// renders `t.someKey`. This module imports nothing, so a client component
// that does import it ships only these strings, never lib/site-config.json.
// A new language is then a data change: add its entry below and its pages
// under /{code}/, and no component changes.
//
// The site's to write and extend: the starter ships it empty.

/** Every string the site's code uses, in the primary language. */
const primary = {
 support:"Contact support",free:"Free",
 contact:{email:"Reply email",message:"Message",send:"Send message",sending:"Sending…",ok:"Message saved. Thank you.",fail:"Your message was not saved. Check your email and message, then try again.",later:"Too many messages. Please try again later."},
 skip:"Skip to content",menu:"Menu",faq:"Frequently asked questions",returnTo:"Choose a vocal",editVocal:"Edit your vocal",credit:"Built with ShipSite",
 studio:{chunkFail:'This tool could not finish loading the page update. Your files, settings and results are still here.',chunkRetry:'Retry',chunkReload:'Reload the page to retry',editor:'Vocal editor',choose:'Choose recordings',drop:'Drop your vocal here',hint:'Drop the take you want to shift — one drop accepts both tracks.',privacy:'WAV or MP3. Your audio stays on this device.',record:'Record vocal',stop:'Stop recording',perm:'Waiting for microphone…',take:'Microphone take',micFail:'Allow microphone access in browser settings or choose a recording instead.',file:'Dry vocal',back:'Backing track',addBack:'Add backing track',replace:'Replace',remove:'Remove backing',swap:'Swap tracks',reset:'Start over',apply:'Apply shifts',more:'More options',pitch:'Pitch',form:'Formants',level:'Backing level',vocal:'Vocal level',delay:'Vocal offset',effect:'Vocal effect',velvet:'Velvet',lift:'Lift',neutral:'Neutral',unit:'st',ms:'ms',mode:'Listen to',processed:'Processed',original:'Original',seek:'Playback position',play:'Play',pause:'Pause',download:'Export WAV',mix:'Processed mix',decode:'Reading audio',shift:'Shifting the vocal',mixing:'Mixing tracks',encoding:'Writing WAV',cancel:'Cancel',badFile:'Could not read this audio. Choose a playable WAV or MP3.',badRender:'Could not finish the mix. Try a shorter recording.',silent:'No sound in the mix. Check the recording and levels.',tooMany:'Choose a vocal and at most one backing track.',audioFail:'Could not play this mix. Try the WAV download.',custom:'Custom settings'},

  // toolStart: "Start",
  // toolErrorTooLarge: "This file is over {limit}. Trim it or pick a smaller one.",
};

export type UiStringKey = keyof typeof primary;
export type UiStrings = typeof primary;

/** Each secondary language, keyed by its locale code ("es", "pt"). Written
 * for that market, not translated word for word: its examples, units and
 * genres are the ones its visitors know. A key left out shows the primary
 * text, which QA reports on that locale's pages. */
const translations: Record<string, Partial<UiStrings>> = {
};

/** The strings of one language, the primary text filling any key it lacks. */
export function uiStringsFor(language: string): UiStrings {
  const code = (language || "").trim().toLowerCase();
  const own = translations[code] ?? translations[code.split("-")[0]] ?? {};
  return { ...primary, ...own } as UiStrings;
}

/** Fill "{name}" slots: formatMessage(t.toolErrorTooLarge, { limit: "50 MB" }). */
export function formatMessage(template: string, values: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (slot, name: string) => (name in values ? String(values[name]) : slot));
}

/** A number as this language writes it (1,234.5 or 1.234,5). */
export function formatNumber(value: number, language: string, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(language || "en", options).format(value);
}

/** A price in its own currency, as this language writes it (R$ 29,90, 9,99 €). */
export function formatPrice(amount: number, currency: string, language: string): string {
  return new Intl.NumberFormat(language || "en", { style: "currency", currency }).format(amount);
}
