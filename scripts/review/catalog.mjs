// Public capabilities grouped by entry. Size, imports and selectors come from the built files.
const items = [];
const groups = {
  native: ['components','native','showcase'],
  interaction: ['interactions','interaction','showcase'],
  data: ['data','data','data/basic'],
  form: ['forms','forms','form-system/basic'],
  advanced: ['advanced-inputs','advanced','advanced/select'],
  layout: ['applications','layout','applications/patterns.html'],
  page: ['applications','layout','applications/agri']
};
let group;
const words = s => s?.split(' ').filter(Boolean) ?? [];
function add(name, purpose, methods, options, events, styles, returns, example, ownership) {
  const [doc, test, sample] = groups[group];
  items.push({ name, group, purpose, methods: words(methods), options: words(options), events: words(events),
    styles: words(styles), returns, example: 'examples/' + (example || sample),
    test: 'tests/' + test + '.spec.mjs', doc: 'docs/' + doc + '.md', ownership });
}
function css(name, purpose, styles, example) {
  add(name, purpose, '', '', '', styles || name, 'HTML', example, 'Author markup');
}
group = 'native';
for (const [name, purpose, styles] of [
  ['typography','Text and headings','body heading secondary muted small code number'], ['link','Navigation links'],
  ['divider','Section boundary'], ['button','Native actions'], ['field','Label, help and feedback','field label help error required'],
  ['input','Text entry'], ['textarea','Multiline entry'], ['select-native','Native options','select'],
  ['checkbox','Boolean or multi-value'], ['radio','Single choice'], ['switch','Boolean switch'],
  ['card','Grouped content'], ['tag','Inline label'], ['badge','Status or count'], ['alert','Inline feedback'],
  ['table-native','Tabular content','table'], ['container','Width constraint'], ['grid','Responsive tracks'],
  ['flex','Wrapping row'], ['stack','Vertical flow'], ['form-layout','Native form layout','form']
]) css(name,purpose,styles);
group = 'interaction';
const modal = 'nb:beforeopen nb:open nb:beforeclose nb:close';
for (const name of ['dialog','drawer','popover','dropdown']) {
  const top = ['dialog','drawer'].includes(name);
  add(name, top ? 'Native dialog surface' : 'Anchored panel', 'open close toggle destroy',
    top ? 'modal backdrop' : 'target placement', modal, name, 'Controller, boolean transitions', null,
    top ? 'Borrows dialog, owns overlay while open' : 'Borrows trigger and panel, releases positioning');
}
add('tooltip','Supplementary text','show hide destroy','text placement showDelay hideDelay','nb:show nb:hide','tooltip','Boolean transitions');
add('tabs','Panel navigation','select destroy','initial activation orientation','nb:beforechange nb:change','tab tabs tablist tabpanel','Controller with index');
for (const name of ['collapse','accordion']) add(name,'Native details','open close toggle destroy',name === 'accordion' ? 'multiple' : '', 'toggle',name,'Boolean transitions');
for (const name of ['toast','notification']) add(name,'Bounded messages','dismiss','scope placement max duration status title description action','nb:show nb:hide',name + ' message messages','Dismiss handle',null,'Owns transient lane and message');
add('confirm','Decision dialog','','title message confirmText cancelText variant scope trigger',modal,'confirm','Promise<boolean>',null,'Owns temporary dialog');
add('loading','Busy indicator','hide','text overlay','nb:show nb:hide','loading','Hide handle',null,'Counted host indicator');
group = 'data';
add('pagination','Page controls','getState update setPage setPageSize destroy','mode page pageSize pageSizes total locale labels onChange jump hasPrevious hasNext','nb:pagechange nb:pagesizechange','pagination page-buttons','Frozen state and boolean updates','showcase');
add('table','Local or remote DataTable','getState refresh setData setDataSource setPage setPageSize setSearch setFilter clearFilters setSort clearSort setColumnVisible getSelectedKeys getSelectedRows clearSelection reset destroy',
  'columns data dataSource initialQuery rowKey rowNumbers selection actions search toolbar pagination caption locale labels maxHeight sticky renderEmpty retry',
  'nb:pagechange nb:pagesizechange nb:sortchange nb:searchchange nb:filterchange nb:selectionchange nb:columnchange nb:querychange nb:load nb:error',
  'table data datatable sticky','State, selected arrays and load promises',null,'Owns rows, generated toolbar, pager and cell cleanup. Borrows table');
group = 'form';
const methods = 'getValue getValues getChangedValues getFormData setValue setValues load reset clear accept isDirty isSubmitting isValidating getState validate validateField getErrors getFormErrors setErrors clearErrors submit cancelSubmit refreshFields destroy';
const options = 'parse rules conditions controls debounce summary messages onSubmit';
const events = 'nb:beforesubmit nb:submitstart nb:submitsuccess nb:submiterror nb:dirtychange nb:formreset';
add('form','Enhance native form',methods,options,events,'form field error','Typed record, FormData and lazy setter, validation and submission promises',null,'Owns errors, validation and registered controls');
add('data-form','Generate native form',methods,options + ' fields submitLabel',events,'form field','Form API','form-system/generator','Owns generated fields and created form');
add('repeat','Repeat field groups','add remove clear load getValues destroy','form fields legend','','field','Group IDs and ordered records','form-system/generator','Borrows Form, owns fieldsets');
group = 'advanced';
const control = 'getValue setValue clear reset focus setDisabled sync own destroy';
const change = 'input change';
const selection = 'options value getValue getLabel render listLabel placeholder dataSource pageSize minLength maxResults debounce context';
for (const name of ['select','auto-complete']) add(name, name === 'select' ? 'Local, multi or remote IDs' : 'Free text suggestions',
  control + ' open close loadMore retry update', selection + (name === 'select' ? ' multiple searchable clearable maxTags maxSelections resolveValues' : ''),
  change, 'combobox choice options option multiselect input-source', name === 'select' ? 'ID, ID array or null' : 'String');
const tree = 'nodes options getId getLabel label value selected multiple leafOnly expanded disabled checkable strategy render context loadChildren';
add('tree','Hierarchy and checks','getValue getValues setValue setValues expand collapse clear reset search focus getPath refresh setDisabled update destroy',
  tree + ' onChange','nb:selectionchange','tree','IDs or path records','advanced/tree');
add('tree-select','Hierarchical selection',control + ' open close update',tree + ' resolvePath placeholder',change,'tree choice input-source','ID, array or null','advanced/tree','Owns child Tree and popup');
add('cascader','Progressive levels',control + ' update validate','options getId getLabel value leafOnly placeholder context loadChildren',change,'cascader input-source','Ordered IDs, async lazy assignment','advanced/tree');
for (const name of ['date-picker','date-range-picker','time-picker','date-time-picker']) {
  const dates = name.startsWith('date-') && name !== 'date-time-picker';
  add(name,'Local calendar or time',control + ' validate' + (dates ? ' open close' : ''), 'value min max ' +
    (dates ? 'label locale firstDay today enhanced disabledDate clearable message' + (name === 'date-range-picker' ? ' end shortcuts maxDays' : '') : 'step seconds clearable'),
    change,dates ? 'date calendar' : 'time','Local string, range record or null','advanced/calendar');
}
for (const name of ['upload','image-upload']) add(name,'Local files and bounded transfers',
  control + ' add start retry cancel cancelAll remove isPending getFiles getResults update validate' + (name === 'image-upload' ? ' getBaseline' : ''),
  'multiple accept maxFiles maxSize validate upload concurrency autoUpload blockPending requireSuccess context' + (name === 'image-upload' ? ' images' : ''),
  change + ' nb:uploadstate','upload file drop' + (name === 'image-upload' ? ' image' : ''),'Files and separate success references','advanced/files','Owns queue, generated controls and local URLs');
add('image-preview','Image gallery','open close next previous update destroy','images label bind',modal,'image-preview preview','Boolean open/close','advanced/files','Owns Dialog and current blob URL');
group = 'layout';
add('app-layout','Responsive shell','collapse expand toggle openMobileMenu closeMobileMenu getState destroy',
  'collapsible collapsed mobileDrawer label closeLabel backdrop','nb:sidebarcollapse nb:sidebarexpand','app sidebar brand skip','Frozen state', 'applications','Borrows sidebar, owns drawer and observer');
add('menu','Navigation and disclosure','setItems setActive clearActive getActive getPath expand collapse destroy',
  'items active expanded accordion onNavigate','click','menu','ID and path records','applications/admin');
add('breadcrumb','Ordered path','setItems destroy','items label','','breadcrumb','Controller','applications/agri');
add('master-detail','Selected record presentation','select back getSelected setLoading destroy','selected onBack','','master-detail','Selected ID','applications/admin/organizations.html');
add('split-pane','Resizable regions','getSizes setSize reset destroy','min max minEnd maxEnd ratio direction breakpoint label','nb:paneresize','split separator','Frozen pixel sizes');
css('header','Application header','app-header brand actions','applications');
css('sidebar','Side navigation','sidebar','applications');
css('page-header','Page heading','page-header actions','applications');
css('toolbar','Wrapping controls','toolbar actions','applications');
group = 'page';
const common = 'title description heading actions before after ';
add('list-page','Table composition','refresh getState destroy',common + 'table tableInstance','','page toolbar','Controller with table','applications/agri/farms.html','Owns generated Table, borrows supplied instance');
add('detail-page','Read-only descriptions','setData destroy',common + 'columns sections data placeholder','','page descriptions','Controller','applications/agri/farm.html');
add('form-page','Editing workflow','load reset isDirty getState destroy',common + 'form formElement formInstance footer sticky submitLabel resetLabel cancelLabel data onCancel','','page form-footer','Controller with form','applications/agri/settings.html','Owns generated Form, borrows supplied instance');
add('dashboard','Metrics and statistics','update destroy',common + 'metrics locale numberFormat loadingLabel emptyLabel','','dashboard metric statistic trend status-list panel-wide','Boolean update');
css('settings-page','Anchored sections','settings','applications/admin/settings.html');
css('auth-layout','Authentication presentation','auth','applications/admin/login.html');
css('result-page','Result presentation','result','applications/admin/403.html');
export default items;
