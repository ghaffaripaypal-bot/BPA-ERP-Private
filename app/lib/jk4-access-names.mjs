// Provisional jk4 access names. Pending owner approval.
// Keep titles, scopes, warehouse groups, and permission labels here only.
// The unpublished migration 0129 must use the same literal strings (see its header).

export const systemOwnerScope = 'admin:system-owner';
export const systemOwnerLabel = 'صاحب سیستم';

export const factoryManagerRole = 'مدیر کارخانه';
export const factoryManagerScope = 'factory-manager';
export const factoryManagerLabel = 'مدیریت کارخانه';

/** Cleanroom + injection warehouse group. Assigned in 0129 to the current WH-CLEAN / WH-INJECTION keeper. */
export const cleanroomKeeperRole = 'انباردار کلین‌روم و تزریق';
export const cleanroomCustodyScope = 'warehouse:custody-cleanroom';
export const cleanroomCustodyLabel = 'مسئولیت انبار کلین‌روم و تزریق';
export const cleanroomCustodyWarehouses = Object.freeze(['WH-CLEAN', 'WH-INJECTION']);
export const cleanroomKeeperSourceRole = 'مسئول انبار کلین‌روم';

/**
 * Raw, consumable, label, mill, scrap, and finished-product warehouses.
 * Named from live warehouse codes whose keeper is currently «سرپرست انبارها»
 * (not the packaging masters WH-PACK / PACKING, which belong to «مسئول واحد بسته‌بندی»).
 */
export const materialsKeeperRole = 'انباردار مواد و محصول';
export const materialsCustodyScope = 'warehouse:custody-materials';
export const materialsCustodyLabel = 'مسئولیت انبار مواد و محصول';
export const materialsCustodyWarehouses = Object.freeze(['WH-RAW', 'WH-CONS', 'WH-LABEL', 'WH-MILL', 'WH-SCRAP', 'WH-FP', 'WH-FIN']);
export const materialsKeeperSourceRole = 'سرپرست انبارها';

/** Physical packaging masters (WH-PACK, PACKING). Current keeper is «مسئول واحد بسته‌بندی». */
export const packagingKeeperRole = 'انباردار بسته‌بندی';
export const packagingCustodyScope = 'packaging:physical-custody';
export const packagingCustodyWarehouses = Object.freeze(['WH-PACK', 'PACKING']);
export const packagingKeeperSourceRole = 'مسئول واحد بسته‌بندی';

/** Assembly warehouse. Granted on the existing «سرپرست تولید» role; that title is not renamed. */
export const assemblyCustodyScope = 'warehouse:custody-assembly';
export const assemblyCustodyLabel = 'مسئولیت انبار مونتاژ';
export const assemblyCustodyWarehouses = Object.freeze(['WH-ASSEMBLY']);
export const assemblyCustodyRole = 'سرپرست تولید';

export const dailyReportCopyAuthorScope = 'daily-reports:copy-author';
export const dailyReportCopyAuthorLabel = 'گزارش کار قابل رونوشت';
export const dailyReportCopyRecipientScope = 'daily-reports:copy-recipient';
export const dailyReportCopyRecipientLabel = 'رونوشت گزارش کار';
export const qcRoleTitle = 'مسئول QC';

export const leaveManageAllScope = 'leave:manage-all';
export const leaveWorkforceScope = 'leave:workforce';
export const leaveRegistrationWorkforceScope = 'leave:registration-workforce';
export const leaveDirectTeamScope = 'leave:direct-team';
export const leaveManageAllLabel = 'مدیریت همهٔ مرخصی‌ها';
export const leaveWorkforceLabel = 'نیروی مونتاژ و تزریق';
export const leaveRegistrationWorkforceLabel = 'ثبت مرخصی نیروی مونتاژ و تزریق';
export const leaveDirectTeamLabel = 'تیم مستقیم مرخصی';

export const assemblyWashScope = 'module:assembly-wash';
export const assemblyWashLabel = 'شست‌وشوی ماژول';
export const bomOwnerScope = 'bom:owner';
export const bomOwnerLabel = 'مالک بازنگری BOM';

export const injectionExecutorScope = 'injection-plan:execute';

const warehouseGroups = [
  [cleanroomCustodyScope, cleanroomCustodyWarehouses],
  [materialsCustodyScope, materialsCustodyWarehouses],
  [packagingCustodyScope, packagingCustodyWarehouses],
  [assemblyCustodyScope, assemblyCustodyWarehouses],
];

export function custodyScopeForWarehouse(code) {
  const id = String(code || '');
  for (const [scope, codes] of warehouseGroups) {
    if (codes.includes(id)) return scope;
  }
  return '';
}

/** Single table of provisional names for docs, tests, and the 0129 header. */
export const provisionalAccessNames = {
  permissions: [
    {scope: systemOwnerScope, label: systemOwnerLabel, grant: 'قدرت صاحب سیستم و ممیز QA', roles: ['ممیز جامع سامانه'], holders: 'usr-milad-zamani (میلاد زمانی)'},
    {scope: factoryManagerScope, label: factoryManagerLabel, grant: 'قدرت‌های سابق isProductionManager', roles: [factoryManagerRole, 'ممیز جامع سامانه'], holders: 'usr-milad-zamani via auditor role; factory-manager role has no user'},
    {scope: cleanroomCustodyScope, label: cleanroomCustodyLabel, grant: 'مسئولیت WH-CLEAN و WH-INJECTION', roles: [cleanroomKeeperRole], holders: 'usr-vahedi پس از انتقال نقش'},
    {scope: materialsCustodyScope, label: materialsCustodyLabel, grant: 'مسئولیت WH-RAW/CONS/LABEL/MILL/SCRAP/FP', roles: [materialsKeeperRole], holders: 'usr-ghavamzadeh پس از انتقال نقش'},
    {scope: packagingCustodyScope, label: 'مسئولیت دریافت بسته‌بندی', grant: 'مسئولیت WH-PACK و PACKING', roles: [packagingKeeperRole], holders: 'usr-danesh پس از انتقال نقش'},
    {scope: assemblyCustodyScope, label: assemblyCustodyLabel, grant: 'مسئولیت WH-ASSEMBLY', roles: [assemblyCustodyRole], holders: 'usr-yazdan (عنوان نقش عوض نمی‌شود)'},
  ],
  roles: [
    {title: factoryManagerRole, grants: 'factory-manager؛ injection-plan:manual و manage-others؛ بدون تأیید خرید', holders: 'هیچ'},
    {title: cleanroomKeeperRole, grants: 'کپی مجوزهای «مسئول انبار کلین‌روم» + custody کلین‌روم/تزریق', holders: 'usr-vahedi'},
    {title: materialsKeeperRole, grants: 'کپی مجوزهای «سرپرست انبارها» (از جمله purchase:receive پس از ۰۱۲۸) + custody مواد/محصول', holders: 'usr-ghavamzadeh'},
    {title: packagingKeeperRole, grants: 'کپی مجوزهای «مسئول واحد بسته‌بندی» + packaging:physical-custody', holders: 'usr-danesh'},
  ],
  pendingOwnerApproval: true,
};
