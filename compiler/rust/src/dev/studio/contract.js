// Keep only the selected operations and their baseline labels in project state.
export function selection(model,enabled) {
  const draft = { ...model, operations:model.operations.filter(op => enabled.includes(op.id)) };
  if (draft.originals) {
    draft.originals = Object.fromEntries(Object.entries(draft.originals).filter(([key]) => {
      const [id] = JSON.parse(key);
      return !id || enabled.includes(id);
    }));
  }
  return draft;
}
