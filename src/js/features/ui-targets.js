// Number of target languages (1 or 2): the line left of the translation blocks on the main screen
// and the switch in the settings window. The value is common to all configurations; the second
// language of every configuration is kept while its block is hidden.
import { EventTypes } from "../core/event-types.js";
import { updateMainSnap } from "./main-snap.js";

export function createUiTargets(ctx) {
  const { bus, elements: E, view } = ctx;

  const saveFromUI = () => bus.emit(EventTypes.SETTINGS_APPLY_TO_UI, { saveFromUI: true });

  // Shows the current value everywhere: the line, the second block, the settings
  function apply() {
    const n = view.targetCount;
    const two = n === 2;

    if (E.targetCountBtn) E.targetCountBtn.dataset.count = String(n);
    E.targetBlock2?.classList.toggle("is-hidden", !two);

    E.targetCountSeg?.querySelectorAll(".target-count-opt").forEach((opt) => {
      const on = Number(opt.dataset.count) === n;
      opt.classList.toggle("active", on);
      opt.setAttribute("aria-pressed", String(on));
    });

    // Nothing to edit for the second language while it is not used
    E.presetTargetLang2Group?.classList.toggle("is-hidden", !two);
    document.querySelectorAll(".button-visibility-group[data-section-group]").forEach((group) => {
      if (group.dataset.sectionGroup === "target2") group.classList.toggle("is-hidden", !two);
    });

    updateMainSnap();
  }

  // The line shows the current state; the title says what it is and how many languages are used
  function updateTexts(t) {
    const label = t.targetCountLabel || "Target languages";
    const title = `${label}: ${view.targetCount}`;
    if (E.targetCountBtn) {
      E.targetCountBtn.title = title;
      E.targetCountBtn.setAttribute("aria-label", title);
    }
    if (E.labelTargetCount) E.labelTargetCount.textContent = label;
  }

  // Phone: every half circle of the line stands at the middle of its translation block, also
  // after the height of a block has changed (the wide layout ignores this, see responsive.css)
  function placeMarks() {
    const button = E.targetCountBtn;
    if (!button) return;
    const top = button.getBoundingClientRect().top;
    const blocks = button.parentElement.querySelectorAll(".targets-blocks .section-block");
    button.querySelectorAll(".tc-mark").forEach((mark, i) => {
      const box = blocks[i]?.getBoundingClientRect();
      if (box?.height) mark.style.setProperty("--tc-y", `${box.top - top + box.height / 2}px`);
    });
  }

  function watchBlocks() {
    if (!window.ResizeObserver) return;
    const observer = new ResizeObserver(placeMarks);
    E.targetCountBtn?.parentElement.querySelectorAll(".targets-blocks .section-block").forEach((block) => observer.observe(block));
  }

  function set(n) {
    const count = n === 1 ? 1 : 2;
    if (count === view.targetCount) return;
    view.targetCount = count;
    // The old second translation could be out of date when the block comes back: it starts empty
    if (count === 1 && E.translatedText2) E.translatedText2.value = "";
    apply();
    updateTexts(ctx.langLoader.getTexts(E.uiLangSelect?.value || "en"));
    saveFromUI();
    // Auto-translate fills the second block at once; otherwise it waits for "Translate"
    if (count === 2) bus.emit(EventTypes.TRANSLATE_IF_AUTO);
  }

  function bind() {
    watchBlocks();
    // The line switches to the other state: 2 -> 1 -> 2
    E.targetCountBtn?.addEventListener("click", () => set(view.targetCount === 2 ? 1 : 2));
    E.targetCountSeg?.addEventListener("click", (e) => {
      const opt = e.target.closest?.(".target-count-opt");
      if (opt) set(Number(opt.dataset.count));
    });
  }

  return { apply, updateTexts, set, bind };
}
