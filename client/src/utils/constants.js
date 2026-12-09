export const CONDITIONS = [
  { value: 'excellent', label: 'Excellent' },
  { value: 'good', label: 'Good' },
  { value: 'fair', label: 'Fair' },
  { value: 'poor', label: 'Poor' },
  { value: 'damaged', label: 'Damaged' },
];

export const BORROWING_STATUS_LABELS = {
  cancelled: 'Cancelled',
  rejected: 'Rejected',
  pending: 'Pending',
  ready_to_release: 'Ready to release',
  returned: 'Returned / Completed',
  awaiting_admin_check: 'Awaiting admin check',
  partially_returned: 'Partially returned',
  overdue: 'Overdue',
  borrowed: 'Borrowed / Released',
};

export const BORROWING_STATUS_OPTIONS = Object.entries(BORROWING_STATUS_LABELS)
  .map(([value, label]) => ({ value, label }));

export const STATUS_STYLES = {
  // accounts
  pending: ['warning', 'Pending'], active: ['success', 'Active'], rejected: ['error', 'Rejected'], suspended: ['neutral', 'Suspended'],
  // requests
  approved: ['success', 'Approved'], partially_approved: ['warning', 'Partially approved'],
  partially_rejected: ['warning', 'Partially rejected'], cancelled: ['neutral', 'Cancelled'],   released: ['info', 'Released'],
  // release stages
  ready_to_release: ['info', 'Ready to release'],
  // transactions
  borrowed: ['info', 'Borrowed'], partially_returned: ['warning', 'Partially returned'], returned: ['success', 'Returned'], overdue: ['error', 'Overdue'],
  awaiting_admin_check: ['info', 'Awaiting admin check'],
  returned_late: ['warning', 'Returned late'],
  // photos
  verified: ['success', 'Verified'],
  // equipment
  available: ['success', 'Available'], limited: ['warning', 'Limited'], unavailable: ['error', 'Unavailable'], inactive: ['neutral', 'Inactive'],
  // conditions
  excellent: ['success', 'Excellent'], good: ['success', 'Good'], fair: ['warning', 'Fair'], poor: ['error', 'Poor'], damaged: ['error', 'Damaged'],
  retired: ['neutral', 'Retired'],
};

export const COLLEGE_FALLBACK = [];
export const YEAR_LEVELS = [1, 2, 3, 4, 5, 6];
