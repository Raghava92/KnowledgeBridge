const task = (text = '') =>
  '<li data-checked="false" data-type="taskItem"><label><input type="checkbox"><span></span></label><div><p>' +
  text +
  '</p></div></li>';
const tasks = (...items: string[]) =>
  '<ul data-type="taskList">' + (items.length ? items : ['']).map(task).join('') + '</ul>';
const bullets = (...items: string[]) =>
  '<ul>' + items.map((item) => '<li><p>' + item + '</p></li>').join('') + '</ul>';
const table = (head: string[], rows: string[][]) =>
  '<table><tbody><tr>' +
  head.map((cell) => '<th><p>' + cell + '</p></th>').join('') +
  '</tr>' +
  rows
    .map((row) => '<tr>' + row.map((cell) => '<td><p>' + cell + '</p></td>').join('') + '</tr>')
    .join('') +
  '</tbody></table><p></p>';

/** Starting points for a new note. The text is the note's own HTML, so nothing has to be formatted by hand. */
export const noteTemplates = [
  {
    id: 'todo',
    label: 'To-do list',
    title: 'To-do list',
    html: '<h2>To-do</h2>' + tasks('', '', ''),
  },
  {
    id: 'meeting',
    label: 'Meeting notes',
    title: 'Meeting notes',
    html:
      '<h2>Meeting notes</h2><p><strong>Date:</strong> </p><p><strong>Who was there:</strong> </p><h3>Agenda</h3>' +
      bullets('', '') +
      '<h3>Decisions</h3>' +
      bullets('') +
      '<h3>Action items</h3>' +
      tasks('', ''),
  },
  {
    id: 'week',
    label: 'Weekly plan',
    title: 'Weekly plan',
    html:
      '<h2>Weekly plan</h2>' +
      table(
        ['Day', 'Focus', 'Done'],
        [
          ['Monday', '', ''],
          ['Tuesday', '', ''],
          ['Wednesday', '', ''],
          ['Thursday', '', ''],
          ['Friday', '', ''],
        ],
      ),
  },
  {
    id: 'qa',
    label: 'Questions log',
    title: 'Questions log',
    html:
      '<h2>Questions I asked</h2><h3>Question</h3><p></p><h3>What I learned</h3>' +
      bullets('') +
      '<h3>Follow up</h3>' +
      tasks(''),
  },
] as const;
