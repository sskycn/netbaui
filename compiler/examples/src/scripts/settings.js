import { createFormPage } from '@netba/ui/form-page';
createFormPage('#settings', { submitLabel: '保存', resetLabel: '重置',
  data: JSON.parse(sessionStorage.getItem('example.preferences') ?? 'null'),
  form: { onSubmit(values) {
    sessionStorage.setItem('example.preferences', JSON.stringify(values));
    document.querySelector('#result').textContent = '已保存至当前会话';
  } }
});
