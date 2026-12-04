(function (root) {
  'use strict';

  const orderSecurity = typeof module === 'object' && module.exports
    ? require('./order-security.js')
    : root.RoohOrderSecurity;

  function normalize(value) {
    return orderSecurity.normalizeDigits(value).normalize('NFKD').toLowerCase()
      .replace(/[\p{M}\u0640]/gu, '')
      .replace(/ى/g, 'ي')
      .replace(/ة/g, 'ه')
      .replace(/[^\p{L}\p{N}]+/gu, ' ')
      .trim();
  }

  function filterLocations(locations, query) {
    const words = normalize(query).split(' ').filter(Boolean);
    if (!words.length) return locations;
    return locations.filter(({ label, name, nameAr }) => {
      const searchable = normalize([label, name, nameAr].join(' '));
      return words.every(word => searchable.includes(word));
    });
  }

  function mount(select, getCopy) {
    const label = select.labels[0];
    const control = document.createElement('div');
    control.className = 'checkout-location-search';
    control.innerHTML = `
      <input type="text" role="combobox" aria-expanded="false" aria-autocomplete="list"
        autocomplete="off" autocapitalize="none" inputmode="search" spellcheck="false">
      <button type="button" class="checkout-location-toggle" tabindex="-1"></button>
      <div class="checkout-location-popup" hidden>
        <ul class="checkout-location-results" role="listbox"></ul>
        <p class="checkout-location-empty" role="status" hidden></p>
      </div>`;
    const input = control.querySelector('input');
    const toggle = control.querySelector('button');
    const popup = control.querySelector('.checkout-location-popup');
    const list = popup.querySelector('ul');
    const empty = popup.querySelector('p');

    input.id = select.id + '-search';
    list.id = select.id + '-options';
    input.setAttribute('aria-controls', list.id);
    input.setAttribute('aria-required', String(select.required));
    list.setAttribute('aria-labelledby', label.id);
    toggle.setAttribute('aria-controls', list.id);
    label.htmlFor = input.id;
    select.hidden = true;
    select.after(control);

    let query = '';
    let active = -1;

    function highlight(index, scroll = false) {
      const previous = list.children[active];
      if (previous) previous.setAttribute('aria-selected', 'false');
      const next = list.children[index];
      active = next ? index : -1;
      if (next) {
        next.setAttribute('aria-selected', 'true');
        input.setAttribute('aria-activedescendant', next.id);
        if (scroll) next.scrollIntoView({ block: 'nearest' });
      } else {
        input.removeAttribute('aria-activedescendant');
      }
    }

    function render() {
      const options = [...select.options].filter(option => option.value && !option.disabled).map(option => ({
        value: option.value, label: option.textContent,
        name: option.dataset.locationName, nameAr: option.dataset.locationNameAr,
      }));
      const matches = filterLocations(options, query);
      list.replaceChildren(...matches.map((match, index) => {
        const row = document.createElement('li');
        row.id = list.id + '-' + index;
        row.setAttribute('role', 'option');
        row.setAttribute('aria-selected', 'false');
        row.dataset.value = match.value;
        row.textContent = match.label;
        return row;
      }));
      active = -1;
      highlight(query ? -1 : matches.findIndex(match => match.value === select.value));
      list.scrollTop = 0;
      const selected = list.children[active];
      if (selected) list.scrollTop = Math.max(0, selected.offsetTop - list.offsetTop);
      empty.hidden = matches.length > 0;
      empty.textContent = empty.hidden ? '' : getCopy().empty;
    }

    function setOpen(open) {
      popup.hidden = !open;
      input.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-expanded', String(open));
      input.placeholder = open ? getCopy().search : select.options[0]?.textContent || '';
    }

    function close() {
      setOpen(false);
      query = '';
      highlight(-1);
      input.value = select.value ? select.selectedOptions[0].textContent : '';
    }

    function open() {
      if (select.disabled || !popup.hidden) return;
      setOpen(true);
      render();
      input.select();
    }

    function choose(row) {
      if (!row || select.disabled) return;
      const changed = select.value !== row.dataset.value;
      select.value = row.dataset.value;
      close();
      if (changed) select.dispatchEvent(new Event('change', { bubbles: true }));
    }

    input.addEventListener('click', open);
    input.addEventListener('focus', () => input.select());
    input.addEventListener('input', () => {
      query = input.value;
      setOpen(true);
      render();
    });
    input.addEventListener('blur', close);
    input.addEventListener('keydown', event => {
      if (event.isComposing) return;
      const { key } = event;
      if (key === 'ArrowDown' || key === 'ArrowUp') {
        event.preventDefault();
        const wasOpen = !popup.hidden;
        open();
        if (!list.children.length) return;
        const direction = key === 'ArrowDown' ? 1 : -1;
        const next = active < 0 ? (direction > 0 ? 0 : list.children.length - 1)
          : active + (wasOpen ? direction : 0);
        highlight(Math.min(Math.max(next, 0), list.children.length - 1), true);
      } else if (key === 'Enter' || key === 'Escape') {
        if (popup.hidden) return;
        event.preventDefault();
        if (key === 'Escape') close();
        else choose(list.children[active] || (list.children.length === 1 ? list.firstElementChild : null));
      }
    });
    control.addEventListener('mousedown', event => {
      if (event.target.closest('button, [role="option"]')) event.preventDefault();
    });
    list.addEventListener('click', event => choose(event.target.closest('[role="option"]')));
    toggle.addEventListener('click', () => {
      if (popup.hidden) {
        input.focus();
        open();
      } else {
        close();
      }
    });
    select.addEventListener('invalid', event => {
      event.preventDefault();
      input.focus();
      open();
    });

    function sync() {
      input.disabled = select.disabled;
      toggle.disabled = select.disabled;
      toggle.setAttribute('aria-label', getCopy().toggle);
      if (popup.hidden || select.disabled) close();
      else {
        input.placeholder = getCopy().search;
        render();
      }
    }

    select.addEventListener('change', sync);
    sync();
    return { input, sync };
  }

  const api = { filterLocations, mount };
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.RoohLocationSearch = api;
})(typeof window === 'undefined' ? globalThis : window);
