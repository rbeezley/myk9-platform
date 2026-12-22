/// <reference lib="dom" />
// The public status page. Text only ever enters the page through textContent: the incident
// message is typed by a person and must never be read as markup.
(function () {
  var STILL_WORKS =
    'What still works: scoring already open on a device keeps saving there and sends itself ' +
    'when the connection returns. Use the printed trial packet for run order and check-in.';
  var state = document.getElementById('state') as HTMLElement;

  function el(tag: string, text: string, className?: string) {
    var node = document.createElement(tag);
    node.textContent = text;
    if (className) node.className = className;
    return node;
  }

  function show(className: string, children: Node[]) {
    var card = document.createElement('div');
    card.className = 'card ' + className;
    children.forEach(function (child: Node) {
      card.appendChild(child);
    });
    state.replaceChildren(card);
  }

  function render(data: { incident: { message: string; postedAt: string } | null }) {
    var incident = data && data.incident;
    if (!incident) {
      show('', [el('h2', 'No problems reported')]);
      return;
    }
    var posted = new Date(incident.postedAt).toLocaleString(undefined, {
      weekday: 'long',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    });
    show('incident', [
      el('h2', 'We know about a problem'),
      el('p', incident.message, 'message'),
      el('p', STILL_WORKS),
      el('p', 'Posted ' + posted, 'quiet'),
    ]);
  }

  function load() {
    fetch('status.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (response) {
        if (!response.ok) throw new Error(String(response.status));
        return response.json();
      })
      .then(render)
      .catch(function () {
        // Keep what is already on screen; only a first load has nothing to show.
        if (!state.querySelector('.card')) {
          show('', [el('h2', 'Could not check the status'), el('p', 'Try again in a minute.')]);
        }
      });
  }

  load();
  setInterval(load, 60000);
})();
