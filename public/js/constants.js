// Справочники, которые используются на сайте
export const STATUSES = [
  { key: 'new', label: 'Новый', color: '#3b82f6' },
  { key: 'in_progress', label: 'В работе', color: '#f59e0b' },
  { key: 'negotiation', label: 'Переговоры', color: '#8b5cf6' },
  { key: 'won', label: 'Успешно завершена', color: '#10b981' },
  { key: 'lost', label: 'Отменена', color: '#ef4444' },
];

export const CLIENT_TYPES = [
  { key: 'person', label: 'Частное лицо' },
  { key: 'company', label: 'Компания' },
  { key: 'ip', label: 'ИП' },
];

export const PRIORITIES = [
  { key: 'low', label: 'Низкий' },
  { key: 'medium', label: 'Средний' },
  { key: 'high', label: 'Высокий' },
];

export const INTERACTION_TYPES = [
  { key: 'call', label: 'Звонок' },
  { key: 'meeting', label: 'Встреча' },
  { key: 'email', label: 'Письмо' },
  { key: 'note', label: 'Заметка' },
];

export const statusLabel = (key) => (STATUSES.find((s) => s.key === key) || {}).label || key;
export const clientTypeLabel = (key) => (CLIENT_TYPES.find((t) => t.key === key) || {}).label || key;
export const priorityLabel = (key) => (PRIORITIES.find((p) => p.key === key) || {}).label || key;
export const interactionLabel = (key) => (INTERACTION_TYPES.find((t) => t.key === key) || {}).label || key;
