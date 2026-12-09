/* Install guide sheet, tailored to the current platform. */

import { icon, esc } from '../lib.js';

export function installSheet(app) {
  const ios = app.isIOS();
  const installed = app.installed();

  const steps = ios
    ? [
        ['Tap the Share button', 'The square with the arrow, in Safari’s toolbar.'],
        ['Choose “Add to Home Screen”', 'Scroll the share sheet if you do not see it.'],
        ['Tap “Add”', 'Nearby opens full screen and can use notifications.'],
        ['Allow notifications', 'Settings → Notifications → Enable alerts. iOS only exposes notifications to installed web apps.']
      ]
    : [
        ['Use the install button', 'Look for the install icon in the address bar, or open the browser menu.'],
        ['Choose “Install app” / “Add to Home screen”', 'Chrome, Edge and Samsung Internet all support this.'],
        ['Open Nearby from your home screen', 'Then allow notifications so alerts can be delivered.'],
        ['Keep the app open while walking', 'Browsers pause GPS in the background; simulation is available for testing.']
      ];

  const html = `
    <div class="sheet-install" id="install-root">
      <header class="install-hero">
        <span class="install-hero__mark">${icon('radar', 28)}</span>
        <div>
          <h2>${installed ? 'Nearby is installed' : 'Add Nearby to your Home Screen'}</h2>
          <p>${installed
            ? 'Alerts can now be delivered while the app is running. Keep it open while you move for continuous GPS checks.'
            : 'Installation unlocks the full-screen experience, notification permission on iOS, and the offline shell.'}</p>
        </div>
      </header>

      <ol class="install-steps">
        ${steps
          .map(
            ([title, body], index) => `
          <li class="install-steps__item">
            <span class="install-steps__n">${index + 1}</span>
            <div><b>${esc(title)}</b><p>${esc(body)}</p></div>
          </li>`
          )
          .join('')}
      </ol>

      <div class="sheet-note">
        ${icon('info', 15)}
        <span>${ios
          ? 'Safari tabs cannot request notification permission — this is a WebKit rule, not a bug in Nearby.'
          : 'Notifications require HTTPS or localhost. Geolocation is paused when the tab is in the background.'}</span>
      </div>

      <div class="form__actions">
        <button class="btn btn--ghost" type="button" data-action="close">Close</button>
        <button class="btn btn--accent" type="button" data-action="request">${icon('bell', 16)} Enable alerts</button>
      </div>
    </div>`;

  return {
    label: 'Install Nearby',
    html,
    mount(body) {
      const root = body.querySelector('#install-root');
      root.addEventListener('click', async (event) => {
        const target = event.target.closest('[data-action]');
        if (!target) return;
        if (target.dataset.action === 'close') app.closeSheet();
        if (target.dataset.action === 'request') {
          await app.requestNotifications();
          app.closeSheet();
        }
      });
    }
  };
}
