// Copyright 2026 James Trefry. MIT License.
// An island: shows how many tasks are done as a meter.
customElements.define("task-count", class extends HTMLElement {
  connectedCallback() {
    const { open, done } = JSON.parse(this.dataset.props);
    const meter = document.createElement("meter");
    meter.max = open + done;
    meter.value = done;
    const label = document.createElement("span");
    label.textContent = ` ${done} of ${open + done} done`;
    this.replaceChildren(meter, label);
  }
});
