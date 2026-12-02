// "Share translation": the translation is put into a link (in the part after "#", which is never
// sent to a server), so the recipient opens the same page with the same texts. No server is involved.
import { EventTypes } from "../core/event-types.js";
import { LANG_CODES } from "../core/presets.js";

const VERSION = "1";
const MAX_LINK = 6000; // longer links are not reliable in messengers: only the text is shared then
const MAX_TEXT = 5000;
const ONE_LINE = 80; // short one-line texts are shared as "word → translation, translation"
const TOAST_MS = 2600;

// The text of the translation: used only when a link cannot be built
export function buildText(snap) {
  const results = snap.results.filter((r) => r);
  const all = [snap.source, ...results];
  const short = all.every((s) => !s.includes("\n")) && all.join("").length <= ONE_LINE;
  if (short) return `${snap.source} → ${results.join(", ")}`;
  return [snap.source, ...results.map((r) => `→ ${r}`)].join("\n");
}

// The whole message: only the address. The text of the translation is sent only when there is no
// address (the link would be too long), so that something is shared anyway
export function buildMessage(text, link) {
  return link || text;
}

// The link with the translation in its fragment; null if it cannot be built
export function buildLink(snap, baseHref) {
  if (!/^https?:/i.test(baseHref)) return null;
  const p = new URLSearchParams();
  p.set("v", VERSION);
  p.set("s", snap.sourceLang);
  p.set("t1", snap.targets[0]);
  if (snap.targets[1]) p.set("t2", snap.targets[1]);
  p.set("q", snap.sourceRaw ?? snap.source);
  p.set("r1", snap.results[0] || "");
  if (snap.targets[1]) p.set("r2", snap.results[1] || "");
  // End marker: whatever a messenger, an address bar or a paste appends after the link ("." or the
  // message text) lands in this value and is ignored, so it can never get into the translation
  p.set("e", "1");
  const link = `${baseHref.split("#")[0]}#${p.toString().replace(/\+/g, "%20")}`; // %20, not "+": a plain space code survives every messenger
  return link.length <= MAX_LINK ? link : null;
}

// Reads a shared translation from location.hash; null if there is none or it is not valid
export function parseHash(hash) {
  if (!hash || hash.length < 2) return null;
  let p;
  try {
    p = new URLSearchParams(hash.slice(1));
  } catch {
    return null;
  }
  if (p.get("v") !== VERSION) return null;
  // No end marker: the link was cut off, so the texts may be incomplete
  if (!(p.get("e") || "").startsWith("1")) return null;
  const s = p.get("s");
  const t1 = p.get("t1");
  const t2 = p.get("t2");
  const q = p.get("q");
  const r1 = p.get("r1");
  if (!LANG_CODES.includes(s) || !LANG_CODES.includes(t1) || (t2 && !LANG_CODES.includes(t2))) return null;
  if (!q || !q.trim() || r1 === null || q.length > MAX_TEXT || r1.length > MAX_TEXT) return null;
  const r2 = t2 ? p.get("r2") || "" : "";
  if (r2.length > MAX_TEXT) return null;
  return {
    sourceLang: s,
    targets: t2 ? [t1, t2] : [t1],
    source: q.trim(),
    sourceRaw: q,
    results: t2 ? [r1, r2] : [r1],
  };
}

export function createShare({ bus, ui, store }) {
  const E = ui.elements;
  const menuItem = () => document.querySelector('#appMenu [data-action="share"]');
  const toast = document.getElementById("toast");
  let current = null; // the translation that is shown now (or null)
  let toastTimer = 0;

  function setCurrent(snap) {
    current = snap;
    const item = menuItem();
    if (item) item.disabled = !snap;
  }

  function showToast(text) {
    if (!toast) return;
    toast.textContent = text;
    toast.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.add("hidden"), TOAST_MS);
  }

  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  }

  // Own window: used where the browser has no system "Share" window
  const byId = (id) => document.getElementById(id);
  const dialog = byId("shareModal");
  let message = ""; // text + link: what the "Copy" button copies

  const isDialogOpen = () => !!dialog && !dialog.classList.contains("hidden");
  const closeDialog = () => dialog?.classList.add("hidden");

  function openDialog(text, link) {
    const enc = encodeURIComponent;
    message = buildMessage(text, link);
    byId("sharePreview").textContent = message;
    // Telegram needs the "url" part; without a link the text goes there
    byId("shareTelegram").href = `https://t.me/share/url?url=${enc(message)}`;
    byId("shareWhatsapp").href = `https://wa.me/?text=${enc(message)}`;
    byId("shareViber").href = `viber://forward?text=${enc(message)}`;
    byId("shareEmail").href = `mailto:?subject=${enc(ui.getTexts().shareLabel)}&body=${enc(message)}`;
    updateTexts(ui.getTexts());
    dialog.classList.remove("hidden");
    byId("shareTelegram").focus({ preventScroll: true });
  }

  function initDialog() {
    if (!dialog) return;
    byId("shareCloseBtn").addEventListener("click", closeDialog);
    dialog.addEventListener("click", (e) => {
      if (e.target === dialog) closeDialog();
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && isDialogOpen()) closeDialog();
    });
    byId("shareList").addEventListener("click", (e) => {
      if (e.target.closest(".share-item:not(#shareCopy)")) setTimeout(closeDialog, 0);
    });
    byId("shareCopy").addEventListener("click", async () => {
      if (!navigator.clipboard) return ui.showAlert("clipboardUnsupported");
      if (await copy(message)) {
        closeDialog();
        showToast(ui.getTexts().shareCopied);
      } else ui.showAlert("clipboardCopyFailed");
    });
  }

  function updateTexts(t) {
    const set = (id, v) => {
      if (byId(id) && v) byId(id).textContent = v;
    };
    set("shareTitle", t.shareLabel);
    set("shareCopy", t.shareCopyBtn);
    const close = byId("shareCloseBtn");
    if (close && t.closeBtnTitle) {
      close.title = t.closeBtnTitle;
      close.setAttribute("aria-label", t.closeBtnTitle);
    }
  }

  async function run() {
    if (!current) return;
    const text = buildText(current);
    const link = buildLink(current, location.href);

    // 1. The system "Share" window (phones, and also Windows, macOS, Chrome, Edge, Safari)
    if (typeof navigator.share === "function") {
      // Everything goes into "text", so the address stays first (apps put "url" after "text" or drop it)
      const data = { text: buildMessage(text, link) };
      try {
        if (!navigator.canShare || navigator.canShare(data)) {
          await navigator.share(data);
          return;
        }
      } catch (err) {
        if (err && err.name === "AbortError") return; // the user closed the window
      }
    }
    // 2. Own window with the messengers
    if (dialog) return openDialog(text, link);
    // 3. Only copy
    if (!navigator.clipboard) return ui.showAlert("clipboardUnsupported");
    const ok = await copy(buildMessage(text, link));
    if (ok) showToast(ui.getTexts().shareCopied);
    else ui.showAlert("clipboardCopyFailed");
  }

  // Puts a received translation on the screen. Nothing is translated and nothing is saved here:
  // the settings are saved only when the user changes something afterwards.
  function apply(share) {
    const targetCount = share.targets.length;
    ui.applySettingsToUI({
      ...store.getSettings(),
      sourceLang: share.sourceLang,
      targetLang1: share.targets[0],
      targetLang2: share.targets[1] || store.getSettings().targetLang2,
      targetCount,
    });
    E.sourceText.value = share.sourceRaw;
    E.translatedText1.value = share.results[0];
    E.translatedText2.value = targetCount === 2 ? share.results[1] : "";
    setCurrent({ ...share });
  }

  // Applies the link of the page; returns true if there was a valid shared translation
  function applyFromLocation() {
    const share = parseHash(location.hash);
    if (!share) return false;
    apply(share);
    return true;
  }

  bus.on(EventTypes.SHARE_RUN, run);
  bus.on(EventTypes.TRANSLATION_CHANGED, setCurrent);
  window.addEventListener("hashchange", applyFromLocation);

  initDialog();
  return { run, applyFromLocation, updateTexts };
}
