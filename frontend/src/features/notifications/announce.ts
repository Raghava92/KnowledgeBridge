/** Shows a short pop-up (bottom right) such as "Reminder set for 3:20 PM". It is not stored in the notification list. */
export function announce(title: string, body = '') {
  window.dispatchEvent(new CustomEvent('kb-announce', { detail: { title, body } }));
}
