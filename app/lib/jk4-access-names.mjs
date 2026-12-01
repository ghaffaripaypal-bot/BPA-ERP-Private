// JK4 access names confirmed by the owner.

export const systemOwnerScope = 'admin:system-owner';
export const systemOwnerLabel = 'صاحب سیستم';

export const factoryManagerRole = 'مدیر کارخانه';
export const factoryManagerScope = 'factory-manager';
export const factoryManagerLabel = 'مدیریت کارخانه';

/** The role covers cleanroom custody. Existing injection custody is separate data. */
export const cleanroomKeeperRole = 'انباردار کلین‌روم';
export const cleanroomCustodyScope = 'warehouse:custody-cleanroom';
export const cleanroomCustodyLabel = 'مسئولیت انبار کلین‌روم';
export const cleanroomCustodyWarehouses = Object.freeze(['WH-CLEAN']);
export const cleanroomKeeperSourceRole = 'مسئول انبار کلین‌روم';

/**
 * Raw, consumable, label, mill, scrap, and finished-product warehouses.
 * Named from live warehouse codes whose keeper is currently «سرپرست انبارها»
 * (not the packaging masters WH-PACK / PACKING, which belong to «مسئول واحد بسته‌بندی»).
 */
export const materialsKeeperRole = 'انباردار کل';
export const goodsKeeperId = 'usr-ghavamzadeh';
export const isGoodsKeeper = user => user?.id === goodsKeeperId && user.roleTitle === materialsKeeperRole;
export const materialsCustodyScope = 'warehouse:custody-materials';
export const materialsCustodyLabel = 'مسئولیت انبار مواد و محصول';
export const materialsCustodyWarehouses = Object.freeze(['WH-RAW', 'WH-CONS', 'WH-LABEL', 'WH-MILL', 'WH-SCRAP', 'WH-FP', 'WH-FIN']);
export const materialsKeeperSourceRole = 'سرپرست انبارها';
export const warehouseManageSettingsScope = 'warehouse:manage-settings';
export const warehouseManageSettingsLabel = 'مدیریت انبارهای مجاز';
export const warehouseExistingNetworkReadScope = 'warehouse:existing-network-read';
export const warehouseExistingNetworkReadLabel = 'مشاهدهٔ انبارهای شبکهٔ موجود';
export const warehousePackingLegacyMovementScope = 'warehouse:packing-legacy-movement';
export const warehousePackingLegacyMovementLabel = 'گردش دستی انبار قدیمی بسته‌بندی';
export const warehousePackingAccessAdminScope = 'warehouse:packing-access-admin';
export const warehousePackingAccessAdminLabel = 'مدیریت دسترسی انبارهای ثبت‌شدهٔ بسته‌بندی';
export const warehouseCatalogIdentityEditScope = 'warehouse:catalog-identity-legacy-edit';
export const warehouseCatalogIdentityEditLabel = 'ثبت نگاشت مصوب شناسنامهٔ کالا';
export const warehouseHistoricalOperationsScope = 'warehouse:historical-operations';
export const warehouseHistoricalOperationsLabel = 'عملیات مصوب انبارهای از پیش ثبت‌شده';
export const warehousePackingLegacyMovementId = 'WHS-AD3F0D38';
export const warehousePackingPrimaryId = 'WHS-WH-PACK';
export const warehouseExistingNetworkReadIds = Object.freeze([
  warehousePackingLegacyMovementId, // PACKING
  'WHS-WH-ASSEMBLY',               // WH-ASSEMBLY
  'WHS-WH-INJECTION',               // WH-INJECTION
  'WHS-CDF2A3F3',                  // WH01
  'WHS-C4C696AA',                  // WHCNS
]);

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
export const dailyReportReceiveAllScope = 'daily-reports:receive-all';
export const dailyReportReceiveAllLabel = 'دریافت همهٔ گزارش‌های روزانه';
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
    {scope: cleanroomCustodyScope, label: cleanroomCustodyLabel, grant: 'مسئولیت WH-CLEAN', roles: [cleanroomKeeperRole], holders: 'usr-vahedi پس از انتقال نقش'},
    {scope: materialsCustodyScope, label: materialsCustodyLabel, grant: 'مسئولیت WH-RAW/CONS/LABEL/MILL/SCRAP/FP', roles: [materialsKeeperRole], holders: 'usr-ghavamzadeh پس از انتقال نقش'},
    {scope: warehouseManageSettingsScope, label: warehouseManageSettingsLabel, grant: 'مدیریت انبار در محدودهٔ دسترسی ثبت‌شده', roles: [materialsKeeperRole], holders: 'usr-ghavamzadeh پس از انتقال نقش'},
    {scope: warehouseExistingNetworkReadScope, label: warehouseExistingNetworkReadLabel, grant: 'مشاهدهٔ انبارهای پیشین بدون اختیار گردش', roles: [materialsKeeperRole], holders: 'usr-ghavamzadeh پس از انتقال نقش'},
    {scope: warehousePackingLegacyMovementScope, label: warehousePackingLegacyMovementLabel, grant: 'ثبت ورود، خروج و برگشت دستی PACKING', roles: [materialsKeeperRole], holders: 'usr-ghavamzadeh پس از انتقال نقش'},
    {scope: warehousePackingAccessAdminScope, label: warehousePackingAccessAdminLabel, grant: 'تنظیم دسترسی کاربران دیگر در PACKING و WH-PACK', roles: [materialsKeeperRole], holders: 'usr-ghavamzadeh پس از انتقال نقش'},
    {scope: warehouseCatalogIdentityEditScope, label: warehouseCatalogIdentityEditLabel, grant: 'ثبت نگاشت و دسته‌بندی مصوب شناسنامهٔ فعال در همان فرم ثبت نگاشت', roles: [materialsKeeperRole], holders: 'usr-ghavamzadeh پس از انتقال نقش'},
    {scope: warehouseHistoricalOperationsScope, label: warehouseHistoricalOperationsLabel, grant: 'انبارگردانی و نام نمایشی PACKING، مونتاژ و تزریق، عملیات تأییدشدهٔ مونتاژ و آستانهٔ موجودی مونتاژ و تزریق', roles: [materialsKeeperRole], holders: 'usr-ghavamzadeh پس از انتقال نقش'},
    {scope: packagingCustodyScope, label: 'مسئولیت دریافت بسته‌بندی', grant: 'مسئولیت WH-PACK و PACKING', roles: [packagingKeeperRole], holders: 'usr-danesh پس از انتقال نقش'},
    {scope: assemblyCustodyScope, label: assemblyCustodyLabel, grant: 'مسئولیت WH-ASSEMBLY', roles: [assemblyCustodyRole], holders: 'usr-yazdan (عنوان نقش عوض نمی‌شود)'},
  ],
  roles: [
    {title: factoryManagerRole, grants: 'مشاهدهٔ بخش‌های عملیاتی، تصمیم خرید، مدیریت کارکرد و دریافت گزارش روزانه', holders: 'هیچ'},
    {title: cleanroomKeeperRole, grants: 'کپی مجوزهای فعلی و مسئولیت کلین‌روم', holders: 'usr-vahedi'},
    {title: materialsKeeperRole, grants: 'کپی مجوزهای «سرپرست انبارها» (از جمله purchase:receive پس از ۰۱۲۸) + custody مواد/محصول', holders: 'usr-ghavamzadeh'},
    {title: packagingKeeperRole, grants: 'کپی مجوزهای «مسئول واحد بسته‌بندی» + packaging:physical-custody', holders: 'usr-danesh'},
  ],
  pendingOwnerApproval: false,
};

// Existing account-scoped authority over leave entitlements and corrections.
export const legacyLeaveManagerId = id => ['usr-milad-zamani','usr-0a582200-0'].includes(id);
