import type { Compression } from "../types.mjs";

// see https://developer.mozilla.org/en-US/docs/Web/HTTP/Headers/Accept-Encoding

// Indicates the identity function (i.e. no compression, nor modification)
const IDENTITY = 'identity';

export function findEncoding(
  acceptEncoding: string | undefined,
  availableCompressions: Compression[],
  preference?: string[]
): Compression | null {
  if (acceptEncoding) {
    let sortedEncodingList = parseEncoding(acceptEncoding);
    sortedEncodingList = takePreferenceIntoAccount(
      sortedEncodingList,
      preference
    );
    return findFirstMatchingCompression(
      sortedEncodingList,
      availableCompressions
    );
  }

  return null;
}

function findFirstMatchingCompression(
  sortedEncodingList: string[],
  availableCompressions: Compression[]
) {
  for (const encoding of sortedEncodingList) {
    if (encoding === IDENTITY) {
      return null;
    }
    for (let availableCompression of availableCompressions) {
      if (encoding === '*' || encoding === availableCompression.encodingName) {
        return availableCompression;
      }
    }
  }
  return null;
}

function takePreferenceIntoAccount(sortedEncodingList: string[], preferences?: string[]) {
  if (!preferences || preferences.length === 0) {
    return sortedEncodingList;
  }

  for (let i = preferences.length - 1; i >= 0; i--) {
    let pref = preferences[i];
    let matchIdx = sortedEncodingList.indexOf(pref);

    if (matchIdx >= 0) {
      sortedEncodingList.splice(matchIdx, 1);
      sortedEncodingList.splice(0, 0, pref);
    }
  }

  return sortedEncodingList;
}

function parseEncoding(acceptedEncoding: string) {
  return acceptedEncoding
    .split(',')
    .map((encoding) => parseQuality(encoding))
    .sort((encodingA, encodingB) => encodingB.q - encodingA.q)
    .filter((encoding) => encoding.q > 0)
    .map((encoding) => encoding.name);
}

function parseQuality(encoding: string) {
  const [name, parameter] = encoding.split(';');
  const quality = parameter?.trim().match(/q=(.*)/);
  return { name: name.trim(), q: quality ? parseFloat(quality[1]) : 1 };
}
