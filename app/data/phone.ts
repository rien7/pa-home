// A topic at an ntfy server, for a phone to be woken through: made here, and
// how each kind of phone comes to it. Whoever knows it can read what comes and
// write there too, so it is as long as a key.

/** 128 bits, in letters that can be typed on a phone when it has to be. */
export const newTopic = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

export const NTFY = "https://ntfy.sh";
/** What was typed for a server, as the start of an address. */
export const serverOf = (typed: string) => {
  const at = typed.trim().replace(/\/+$/, "") || NTFY;
  return /^[a-z][a-z0-9+.-]*:\/\//i.test(at) ? at : `https://${at}`;
};

export const topicOf = (address: string) => {
  const cut = address.lastIndexOf("/");
  return { server: address.slice(0, cut), topic: address.slice(cut + 1) };
};

export type Phone = "android" | "iphone";
/** What the phone's camera is shown. ntfy for Android opens `ntfy://` and subscribes (docs.ntfy.sh/subscribe/phone/#ntfy-links); the one for iPhone has no such link, so there it is the topic's page, where its name can be copied. */
export const subscribeLink = (address: string, phone: Phone) => (phone === "android" ? `ntfy://${address.replace(/^https:\/\//, "")}?display=pa-home` : address);
