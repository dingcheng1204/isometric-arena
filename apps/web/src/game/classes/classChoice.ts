// Which class to play: ?class=… in the URL, else the last pick in this browser, else the default.

import { DEFAULT_CLASS, isClassId, type ClassId } from '@arena/shared';

const CLASS_KEY = 'arena.class';

/** The class named in the query string (?class=mage), or null. */
export function classFromSearch(search: string): ClassId | null {
  const v = new URLSearchParams(search).get('class');
  return isClassId(v) ? v : null;
}

function stored(): ClassId | null {
  try {
    const v = window.localStorage.getItem(CLASS_KEY);
    return isClassId(v) ? v : null;
  } catch {
    return null;
  }
}

export function initialClass(search: string): ClassId {
  return classFromSearch(search) ?? stored() ?? DEFAULT_CLASS;
}

export function rememberClass(c: ClassId): void {
  try {
    window.localStorage.setItem(CLASS_KEY, c);
  } catch {
    // storage unavailable: the pick still applies to this page
  }
}

/**
 * Open the class picker on arrival? Only for someone who has never picked and didn't name a class in the
 * URL. Automated browsers (the e2e tests) skip it, so it never covers what they click; they open it with C.
 */
export function shouldOfferPicker(search: string): boolean {
  return classFromSearch(search) === null && stored() === null && !navigator.webdriver;
}
