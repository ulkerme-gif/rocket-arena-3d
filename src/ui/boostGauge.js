/** Fills the round boost gauge (see .boost-widget in main.css). */
export function setBoostGauge(widget, boost) {
  if (!widget || widget.dataset.boost === String(boost)) return;
  widget.dataset.boost = String(boost);
  widget.style.setProperty('--boost', String(boost));
  widget.classList.toggle('is-full', boost >= 100);
  widget.classList.toggle('is-low', boost > 0 && boost <= 12);
}
