import { createRoot } from 'react-dom/client';
import '../../app/theme-tokens.css';
import '../../app/globals.css';
import '../../app/release-theme.css';
import '../../app/appearance.css';
import '../../app/form-review.css';
import '../../app/design-system.css';
import Home from '../../app/page';

const params = new URLSearchParams(location.search);
const roleKey = params.get('role') || 'owner';

const ROLES: Record<
  string,
  { id: string; displayName: string; roleTitle: string; extraScopes: string[] }
> = {
  owner: {
    id: 'usr-milad-zamani',
    displayName: 'میلاد زمانی',
    roleTitle: 'ممیز جامع سامانه',
    extraScopes: [
      'admin:system-owner',
      'exit-permits:warehouse',
      'exit-permits:security',
      'exit-permits:management',
    ],
  },
  keeper: {
    id: 'usr-ghavamzadeh',
    displayName: 'قوام‌زاده',
    roleTitle: 'انباردار کل',
    extraScopes: ['exit-permits:warehouse'],
  },
  security: {
    id: 'usr-rahimi',
    displayName: 'ناصر رحیمی',
    roleTitle: 'نگهبانی',
    extraScopes: ['exit-permits:security'],
  },
  manager: {
    id: 'usr-manager',
    displayName: 'مدیر کارخانه',
    roleTitle: 'مدیر کارخانه',
    extraScopes: ['exit-permits:management'],
  },
};

const activeRole = ROLES[roleKey] || ROLES.owner;
const baseViews = ['dashboard', 'profile', 'exit-permits', 'master-definitions', 'warehouse'];
const currentUser = {
  id: activeRole.id,
  username: 'local.fixture',
  displayName: activeRole.displayName,
  roleTitle: activeRole.roleTitle,
  email: '',
  mobile: '',
  avatarKey: '',
  mustChangePin: 0,
  accessResolved: true,
  permissions: [
    ...baseViews.map((viewId) => ({
      roleTitle: activeRole.roleTitle,
      viewId,
      canView: 1,
      canRecord: 1,
      canEdit: 1,
      canApprove: 1,
      canDelete: 1,
      canExport: 1,
      canPrint: 1,
    })),
    ...activeRole.extraScopes.map((viewId) => ({
      roleTitle: activeRole.roleTitle,
      viewId,
      canView: 1,
      canRecord: 0,
      canEdit: 0,
      canApprove: 0,
      canDelete: 0,
      canExport: 0,
      canPrint: 0,
    })),
  ],
};

let exitTypes = [
  {
    id: 'EXITTYPE-PRODUCT',
    code: 'PRODUCT',
    name: 'محصول',
    requiresReturn: false,
    sortOrder: 10,
    isActive: true,
    createdByName: 'سیستم',
    createdAt: '1405/09/01',
    updatedAt: '1405/09/01',
  },
  {
    id: 'EXITTYPE-LOAN',
    code: 'LOAN',
    name: 'امانی',
    requiresReturn: true,
    sortOrder: 20,
    isActive: true,
    createdByName: 'سیستم',
    createdAt: '1405/09/01',
    updatedAt: '1405/09/01',
  },
  {
    id: 'EXITTYPE-REPAIR',
    code: 'REPAIR',
    name: 'تعمیر',
    requiresReturn: true,
    sortOrder: 30,
    isActive: true,
    createdByName: 'سیستم',
    createdAt: '1405/09/01',
    updatedAt: '1405/09/01',
  },
];

const warehouses = [
  { id: 'wh-fp', code: 'WH-FP', name: 'انبار محصول نهایی', warehouseType: 'finished' },
  { id: 'wh-cons', code: 'WH-CONS', name: 'انبار مصرفی و تجهیزات', warehouseType: 'general' },
];

const stockItems = [
  {
    id: 'item-1',
    warehouseId: 'wh-fp',
    warehouseName: 'انبار محصول نهایی',
    catalogItemId: 'CAT-1',
    itemName: 'تروکار ۱۰ دوقلو استریل',
    unit: 'عدد',
    lotNumber: 'TR10-1405-09A',
    currentQty: 40,
    maxOutboundQty: 40,
    blocked: false,
    blockReason: '',
  },
  {
    id: 'item-2',
    warehouseId: 'wh-cons',
    warehouseName: 'انبار مصرفی و تجهیزات',
    catalogItemId: 'CAT-2',
    itemName: 'گیج کنترل ابعادی کالیبراسیون',
    unit: 'عدد',
    lotNumber: 'CAL-042',
    currentQty: 4,
    maxOutboundQty: 4,
    blocked: false,
    blockReason: '',
  },
  {
    id: 'item-3',
    warehouseId: 'wh-cons',
    warehouseName: 'انبار مصرفی و تجهیزات',
    catalogItemId: 'CAT-3',
    itemName: 'المنت حرارتی قالب تزریق ۶۰ تن',
    unit: 'عدد',
    lotNumber: 'HTR-60T',
    currentQty: 6,
    maxOutboundQty: 6,
    blocked: false,
    blockReason: '',
  },
];

const permits: Record<string, any> = {
  'ep-overdue-loan': {
    id: 'ep-overdue-loan',
    permitNo: 'EP-1405-0001',
    exitTypeId: 'EXITTYPE-LOAN',
    exitTypeCode: 'LOAN',
    exitTypeName: 'امانی',
    requiresReturn: true,
    reason: 'ارسال امانی برای آزمایش و ارزیابی بالینی',
    recipientName: 'دکتر رضایی — بیمارستان پارس',
    destination: 'تهران، مرکز تجهیزات پزشکی پارس',
    plannedExitDate: '1405/09/05',
    expectedReturnDate: '1405/09/12',
    notes: 'با جعبه محافظ تحویل داده شد',
    status: 'exited',
    statusLabel: 'خارج‌شده — در انتظار برگشت',
    revision: 4,
    requesterUserId: 'usr-req',
    requesterName: 'سارا محمدی',
    warehouseReviewerId: 'usr-ghavamzadeh',
    warehouseReviewerName: 'قوام‌زاده',
    warehouseReviewedAt: '1405/09/05 09:15',
    warehouseNote: 'موجودی و Lot کنترل و تأیید شد',
    securityReviewerId: 'usr-rahimi',
    securityReviewerName: 'ناصر رحیمی',
    securityReviewedAt: '1405/09/05 10:05',
    securityNote: 'بسته‌بندی و مشخصات گیرنده تطبیق داده شد',
    managementReviewerId: 'usr-milad-zamani',
    managementReviewerName: 'میلاد زمانی',
    managementReviewedAt: '1405/09/05 11:20',
    managementNote: 'خروج امانی با تعهد برگشت تأیید شد',
    gateActorId: 'usr-rahimi',
    gateActorName: 'ناصر رحیمی',
    actualExitDate: '1405/09/05',
    actualExitAt: '1405/09/05 13:40',
    gateNote: 'خروج با خودروی سواری ۴۴ج۵۱۲',
    returnActorId: '',
    returnActorName: '',
    actualReturnDate: '',
    actualReturnAt: '',
    returnNote: '',
    rejectionStage: '',
    rejectionReason: '',
    rejectedById: '',
    rejectedByName: '',
    rejectedAt: '',
    createdAt: '1405/09/05 08:40',
    updatedAt: '1405/09/05 13:40',
    isOpenReturn: true,
    isOverdue: true,
    overdueDays: 6,
    remainingDays: 0,
    canPrintSheet: true,
    allFourConfirmed: true,
    items: [
      {
        id: 'epi-1',
        permitId: 'ep-overdue-loan',
        lineNo: 1,
        warehouseId: 'wh-cons',
        warehouseName: 'انبار مصرفی و تجهیزات',
        inventoryItemId: 'item-2',
        catalogItemId: 'CAT-2',
        itemName: 'گیج کنترل ابعادی کالیبراسیون',
        unit: 'عدد',
        lotNumber: 'CAL-042',
        requestedQty: 2,
        approvedQty: 2,
        outMovementId: 'MOV-14050905-A1B2',
        returnMovementId: '',
        notes: 'همراه گواهی کالیبراسیون',
      },
    ],
  },
  'ep-repair-open': {
    id: 'ep-repair-open',
    permitNo: 'EP-1405-0002',
    exitTypeId: 'EXITTYPE-REPAIR',
    exitTypeCode: 'REPAIR',
    exitTypeName: 'تعمیر',
    requiresReturn: true,
    reason: 'ارسال جهت سیم‌پیچی و تعویض ترموکوپل',
    recipientName: 'کارگاه صنعتی البرز',
    destination: 'شهرک صنعتی صفادشت',
    plannedExitDate: '1405/09/15',
    expectedReturnDate: '1405/09/25',
    notes: '',
    status: 'exited',
    statusLabel: 'خارج‌شده — در انتظار برگشت',
    revision: 4,
    requesterUserId: 'usr-arefnia',
    requesterName: 'عارف‌نیا',
    warehouseReviewerId: 'usr-ghavamzadeh',
    warehouseReviewerName: 'قوام‌زاده',
    warehouseReviewedAt: '1405/09/15 09:00',
    warehouseNote: 'قطعه تحویل شد',
    securityReviewerId: 'usr-rahimi',
    securityReviewerName: 'ناصر رحیمی',
    securityReviewedAt: '1405/09/15 09:40',
    securityNote: 'تأیید کنترل بار',
    managementReviewerId: 'usr-milad-zamani',
    managementReviewerName: 'میلاد زمانی',
    managementReviewedAt: '1405/09/15 10:15',
    managementNote: 'مورد تأیید است',
    gateActorId: 'usr-rahimi',
    gateActorName: 'ناصر رحیمی',
    actualExitDate: '1405/09/15',
    actualExitAt: '1405/09/15 11:10',
    gateNote: 'تحویل نماینده کارگاه',
    returnActorId: '',
    returnActorName: '',
    actualReturnDate: '',
    actualReturnAt: '',
    returnNote: '',
    rejectionStage: '',
    rejectionReason: '',
    rejectedById: '',
    rejectedByName: '',
    rejectedAt: '',
    createdAt: '1405/09/15 08:30',
    updatedAt: '1405/09/15 11:10',
    isOpenReturn: true,
    isOverdue: false,
    overdueDays: 0,
    remainingDays: 7,
    canPrintSheet: true,
    allFourConfirmed: true,
    items: [
      {
        id: 'epi-2',
        permitId: 'ep-repair-open',
        lineNo: 1,
        warehouseId: 'wh-cons',
        warehouseName: 'انبار مصرفی و تجهیزات',
        inventoryItemId: 'item-3',
        catalogItemId: 'CAT-3',
        itemName: 'المنت حرارتی قالب تزریق ۶۰ تن',
        unit: 'عدد',
        lotNumber: 'HTR-60T',
        requestedQty: 2,
        approvedQty: 2,
        outMovementId: 'MOV-14050915-C3D4',
        returnMovementId: '',
        notes: '',
      },
    ],
  },
  'ep-ready-gate': {
    id: 'ep-ready-gate',
    permitNo: 'EP-1405-0003',
    exitTypeId: 'EXITTYPE-PRODUCT',
    exitTypeCode: 'PRODUCT',
    exitTypeName: 'محصول',
    requiresReturn: false,
    reason: 'ارسال سفارش فروش فاکتور ۴۸۱۲',
    recipientName: 'شرکت پخش تجهیزات درمان گستر',
    destination: 'تهران، انبار مرکزی پخش',
    plannedExitDate: '1405/09/18',
    expectedReturnDate: '',
    notes: 'بارگیری با پالت پلاستیکی',
    status: 'approved_for_exit',
    statusLabel: 'صادرشده — آمادهٔ خروج در درب',
    revision: 3,
    requesterUserId: 'usr-sales',
    requesterName: 'رستمی',
    warehouseReviewerId: 'usr-ghavamzadeh',
    warehouseReviewerName: 'قوام‌زاده',
    warehouseReviewedAt: '1405/09/18 08:45',
    warehouseNote: 'موجودی و Lot استریل تأیید شد',
    securityReviewerId: 'usr-rahimi',
    securityReviewerName: 'ناصر رحیمی',
    securityReviewedAt: '1405/09/18 09:20',
    securityNote: 'تعداد کارتن و مشخصات راننده کنترل شد',
    managementReviewerId: 'usr-milad-zamani',
    managementReviewerName: 'میلاد زمانی',
    managementReviewedAt: '1405/09/18 10:00',
    managementNote: 'صدور مجوز خروج بلامانع است',
    gateActorId: '',
    gateActorName: '',
    actualExitDate: '',
    actualExitAt: '',
    gateNote: '',
    returnActorId: '',
    returnActorName: '',
    actualReturnDate: '',
    actualReturnAt: '',
    returnNote: '',
    rejectionStage: '',
    rejectionReason: '',
    rejectedById: '',
    rejectedByName: '',
    rejectedAt: '',
    createdAt: '1405/09/18 08:15',
    updatedAt: '1405/09/18 10:00',
    isOpenReturn: false,
    isOverdue: false,
    overdueDays: 0,
    remainingDays: null,
    canPrintSheet: true,
    allFourConfirmed: false,
    items: [
      {
        id: 'epi-3',
        permitId: 'ep-ready-gate',
        lineNo: 1,
        warehouseId: 'wh-fp',
        warehouseName: 'انبار محصول نهایی',
        inventoryItemId: 'item-1',
        catalogItemId: 'CAT-1',
        itemName: 'تروکار ۱۰ دوقلو استریل',
        unit: 'عدد',
        lotNumber: 'TR10-1405-09A',
        requestedQty: 15,
        approvedQty: 15,
        outMovementId: '',
        returnMovementId: '',
        notes: 'بسته ۱۵ عددی',
      },
    ],
  },
};

if (roleKey === 'keeper') {
  const original = stockItems[0];
  const gauge = stockItems[1];
  const draft = permits['ep-ready-gate'];
  permits['ep-warehouse'] = {
    ...draft, id: 'ep-warehouse', permitNo: 'EP-1405-0004',
    status: 'pending_warehouse', statusLabel: 'منتظر انباردار', revision: 1,
    warehouseReviewedAt: '', securityReviewedAt: '', managementReviewedAt: '', canPrintSheet: false,
    items: [
      { ...draft.items[0], id: 'line-1', permitId: 'ep-warehouse' },
      { ...permits['ep-overdue-loan'].items[0], id: 'line-2', lineNo: 2, permitId: 'ep-warehouse',
        catalogItemId: '', outMovementId: '' },
    ],
  };
  original.lotNumber = 'CHANGED';
  gauge.catalogItemId = '';
  stockItems.push(
    { ...original, id: 'different-catalog', catalogItemId: 'CAT-X' },
    { ...original, id: 'different-name', itemName: 'کالای دیگر' },
    { ...original, id: 'reserved', lotNumber: 'FULL', maxOutboundQty: 0 },
    { ...original, id: 'alternative', lotNumber: 'FREE' },
    { ...gauge, id: 'different-identity', catalogItemId: 'CAT-2' }
  );
}

const histories: Record<string, any[]> = {
  'ep-overdue-loan': [
    { id: 'h1', permitId: 'ep-overdue-loan', stage: 'requester', action: 'create', actorUserId: 'usr-req', actorName: 'سارا محمدی', note: 'ارسال امانی برای ارزیابی بالینی', details: {}, createdAt: '1405/09/05 08:40' },
    { id: 'h2', permitId: 'ep-overdue-loan', stage: 'warehouse', action: 'approve', actorUserId: 'usr-ghavamzadeh', actorName: 'قوام‌زاده', note: 'موجودی و Lot کنترل شد', details: {}, createdAt: '1405/09/05 09:15' },
    { id: 'h3', permitId: 'ep-overdue-loan', stage: 'security', action: 'approve', actorUserId: 'usr-rahimi', actorName: 'ناصر رحیمی', note: 'بسته‌بندی کنترل شد', details: {}, createdAt: '1405/09/05 10:05' },
    { id: 'h4', permitId: 'ep-overdue-loan', stage: 'management', action: 'approve', actorUserId: 'usr-milad-zamani', actorName: 'میلاد زمانی', note: 'تأیید نهایی مدیریت', details: {}, createdAt: '1405/09/05 11:20' },
    { id: 'h5', permitId: 'ep-overdue-loan', stage: 'gate', action: 'gate_exit', actorUserId: 'usr-rahimi', actorName: 'ناصر رحیمی', note: 'خروج با خودروی ۴۴ج۵۱۲', details: {}, createdAt: '1405/09/05 13:40' },
  ],
  'ep-repair-open': [
    { id: 'h6', permitId: 'ep-repair-open', stage: 'requester', action: 'create', actorUserId: 'usr-arefnia', actorName: 'عارف‌نیا', note: '', details: {}, createdAt: '1405/09/15 08:30' },
    { id: 'h7', permitId: 'ep-repair-open', stage: 'gate', action: 'gate_exit', actorUserId: 'usr-rahimi', actorName: 'ناصر رحیمی', note: 'تحویل نماینده کارگاه', details: {}, createdAt: '1405/09/15 11:10' },
  ],
  'ep-ready-gate': [
    { id: 'h8', permitId: 'ep-ready-gate', stage: 'requester', action: 'create', actorUserId: 'usr-sales', actorName: 'رستمی', note: 'فاکتور ۴۸۱۲', details: {}, createdAt: '1405/09/18 08:15' },
    { id: 'h9', permitId: 'ep-ready-gate', stage: 'warehouse', action: 'approve', actorUserId: 'usr-ghavamzadeh', actorName: 'قوام‌زاده', note: 'موجودی و Lot استریل تأیید شد', details: {}, createdAt: '1405/09/18 08:45' },
    { id: 'h10', permitId: 'ep-ready-gate', stage: 'security', action: 'approve', actorUserId: 'usr-rahimi', actorName: 'ناصر رحیمی', note: 'تعداد کارتن و مشخصات راننده کنترل شد', details: {}, createdAt: '1405/09/18 09:20' },
    { id: 'h11', permitId: 'ep-ready-gate', stage: 'management', action: 'approve', actorUserId: 'usr-milad-zamani', actorName: 'میلاد زمانی', note: 'صدور مجوز خروج بلامانع است', details: {}, createdAt: '1405/09/18 10:00' },
  ],
};

function capabilitiesForRole() {
  return {
    canView: true,
    canCreate: true,
    canWarehouse: activeRole.extraScopes.includes('exit-permits:warehouse'),
    canSecurity: activeRole.extraScopes.includes('exit-permits:security'),
    canManagement: activeRole.extraScopes.includes('exit-permits:management'),
    canPrint: true,
    canSeeAll: true,
  };
}

function listPayload() {
  const all = Object.values(permits);
  const openReturnPermits = all.filter((row) => row.requiresReturn && row.status === 'exited');
  return {
    permits: all,
    openReturnPermits,
    overdueSummary: {
      totalOpen: openReturnPermits.length,
      overdueCount: openReturnPermits.filter((row) => row.isOverdue).length,
      dueTodayCount: 0,
      onTimeCount: openReturnPermits.filter((row) => !row.isOverdue).length,
    },
    types: exitTypes.filter((row) => row.isActive),
    capabilities: capabilitiesForRole(),
    today: '1405/09/18',
    warehouses,
    stockItems,
  };
}

const localFetch = window.fetch.bind(window);
window.fetch = async (input, options) => {
  const url = new URL(
    typeof input === 'string' ? input : input instanceof Request ? input.url : String(input),
    location.origin
  );
  // The integration test intercepts these requests and runs both route handlers against one in-memory DB.
  if (location.hostname === '127.0.0.1' && params.has('sqlite') &&
      ['/api/auth/me', '/api/profile', '/api/exit-permits', '/api/sterile-dispatches'].includes(url.pathname)) {
    return localFetch(input, options);
  }
  const method = options?.method || 'GET';
  const json = (data: unknown, status = 200) =>
    Promise.resolve(
      new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
      })
    );

  if (url.pathname === '/api/auth/me' || url.pathname === '/api/profile') {
    return json({ user: currentUser });
  }
  if (url.pathname === '/api/appearance') {
    return json({ preferences: { theme: 'light', backgroundKey: '' } });
  }
  if (url.pathname === '/api/notifications') {
    return json({ notifications: [] });
  }
  if (url.pathname === '/api/push') {
    return json({ preferences: {}, devices: [], configured: false, publicKey: '' });
  }
  if (url.pathname === '/api/master-definitions') {
    return json({ definitions: [], permissions: { canManage: true } });
  }
  if (url.pathname === '/api/exit-permit-types') {
    if (method === 'POST') {
      const body = JSON.parse(String(options?.body || '{}'));
      if (body.action === 'save') {
        if (body.id) {
          exitTypes = exitTypes.map((row) =>
            row.id === body.id
              ? {
                  ...row,
                  code: String(body.code).toUpperCase(),
                  name: body.name,
                  requiresReturn: Boolean(body.requiresReturn),
                  sortOrder: Number(body.sortOrder || row.sortOrder),
                }
              : row
          );
        } else {
          exitTypes = [
            ...exitTypes,
            {
              id: `EXITTYPE-${Date.now()}`,
              code: String(body.code).toUpperCase(),
              name: body.name,
              requiresReturn: Boolean(body.requiresReturn),
              sortOrder: Number(body.sortOrder || 40),
              isActive: true,
              createdByName: currentUser.displayName,
              createdAt: '1405/09/18',
              updatedAt: '1405/09/18',
            },
          ];
        }
      } else if (body.action === 'set-active') {
        exitTypes = exitTypes.map((row) =>
          row.id === body.id ? { ...row, isActive: Boolean(body.isActive) } : row
        );
      } else if (body.action === 'delete') {
        exitTypes = exitTypes.filter((row) => row.id !== body.id);
      }
      return json({ types: exitTypes });
    }
    return json({
      types: exitTypes,
      permissions: { canCreate: true, canEdit: true, canDelete: true, canManage: true },
    });
  }
  if (url.pathname === '/api/exit-permits') {
    if (method === 'GET') {
      const id = url.searchParams.get('id');
      if (id) {
        const permit = permits[id];
        if (!permit) return json({ error: 'مجوز پیدا نشد.' }, 404);
        return json({ permit, history: histories[id] || [], capabilities: capabilitiesForRole() });
      }
      return json(listPayload());
    }
    if (method === 'POST') {
      const body = JSON.parse(String(options?.body || '{}'));
      if (body.action === 'warehouse-approve') {
        Object.assign(window, { approvedItems: body.items });
        const target = permits[body.id];
        target.status = 'pending_security';
        target.statusLabel = 'منتظر نگهبانی';
        return json({ permit: target, history: [] });
      }
      if (body.action === 'gate-exit') {
        const target = permits[body.id];
        target.status = 'exited';
        target.statusLabel = target.requiresReturn ? 'خارج‌شده — در انتظار برگشت' : 'خارج‌شده (تکمیل‌شده)';
        target.revision += 1;
        target.gateActorName = currentUser.displayName;
        target.actualExitDate = body.actualExitDate || '1405/09/18';
        target.actualExitAt = `${body.actualExitDate || '1405/09/18'} ${body.actualExitTime || '14:15'}`;
        target.gateNote = body.note || '';
        target.allFourConfirmed = true;
        target.items = target.items.map((item: any) => ({ ...item, outMovementId: 'MOV-14050918-GATE' }));
        histories[body.id] = [
          ...(histories[body.id] || []),
          { id: `h-${Date.now()}`, permitId: body.id, stage: 'gate', action: 'gate_exit', actorUserId: currentUser.id, actorName: currentUser.displayName, note: body.note || '', details: {}, createdAt: target.actualExitAt },
        ];
        return json({ id: body.id, permit: target, history: histories[body.id] });
      }
      if (body.action === 'record-return') {
        const target = permits[body.id];
        target.status = 'returned';
        target.statusLabel = 'برگشت‌خورده و بسته‌شده';
        target.revision += 1;
        target.isOpenReturn = false;
        target.isOverdue = false;
        target.returnActorName = currentUser.displayName;
        target.actualReturnDate = body.actualReturnDate || '1405/09/18';
        target.returnNote = body.note || '';
        target.items = target.items.map((item: any) => ({ ...item, returnMovementId: 'MOV-14050918-RET' }));
        histories[body.id] = [
          ...(histories[body.id] || []),
          { id: `h-${Date.now()}`, permitId: body.id, stage: 'return', action: 'record_return', actorUserId: currentUser.id, actorName: currentUser.displayName, note: body.note || '', details: {}, createdAt: target.actualReturnDate },
        ];
        return json({ id: body.id, permit: target, history: histories[body.id] });
      }
      return json({ id: body.id || 'ep-new', permit: Object.values(permits)[0], history: [] }, 201);
    }
  }
  return json({
    warehouses: [],
    items: [],
    movements: [],
    catalogItems: [],
    products: [],
    revisions: [],
    lines: [],
    modules: [],
    parts: [],
    records: [],
    plans: [],
    releases: [],
    transfers: [],
    requests: [],
    history: [],
    personnel: [],
    orders: [],
    executors: [],
    sources: [],
    batches: [],
    dispatches: [],
    permissions: { canMove: false, canManage: false, canImport: false, canCreate: false, recordWarehouseIds: [], approveWarehouseIds: [], canQc: false },
    nextCursor: null,
  });
};

createRoot(document.getElementById('root')!).render(<Home />);
