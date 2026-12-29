const field = 'label help error name disabled required form autocomplete';
const input = field + ' type value size placeholder readonly min max step minlength maxlength checked multiple accept pattern list inputmode capture';
// Native destination and consumed or forwarded attributes. Only these tags expand.
export const definitions = {
  button: ['button', 'type variant size open close block disabled name value form formmethod formaction formnovalidate formtarget formenctype'],
  input: ['input', input], textarea: ['textarea', field + ' size placeholder readonly minlength maxlength rows cols wrap'],
  select: ['select', field + ' size multiple searchable'], checkbox: ['input', field + ' value checked'],
  radio: ['input', field + ' value checked'], switch: ['input', field + ' value checked'],
  card: ['section'], tag: ['span','variant'], badge: ['span','variant dot'], alert: ['div','variant'],
  divider: ['hr','vertical'], container: ['div','fluid'], grid: ['div','columns gap'], flex: ['div','gap'], stack: ['div','gap'],
  dialog: ['dialog','size backdrop open'], drawer: ['dialog','placement backdrop open'],
  dropdown: ['div','label placement'], popover: ['div','label placement'], tooltip: ['button','text placement disabled'],
  tabs: ['div','label activation orientation'], collapse: ['details','open name'], accordion: ['div','multiple'],
  app: ['div','enhance'], header: ['header','sticky'], sidebar: ['aside'], menu: ['nav','label enhance'],
  breadcrumb: ['nav','label'], 'page-header': ['header'],
  form: ['form','action name method enctype novalidate autocomplete target'],
  table: ['table','row-key pagination caption'], link: ['a','href target rel download'],
  main: ['main'], footer: ['footer']
};
