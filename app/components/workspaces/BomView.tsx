"use client";
import {DraftForm,useDraftState,useDraftActions} from '../FormDraft';
import {WorkspaceSubnav} from '../Workspace';
import {markFormCommitted} from '../../lib/form-draft-events.mjs';
import {BOM_OWNER_ID} from '../../lib/bom-revision-policy.mjs';
import {fallbackInventoryUnits} from '../../lib/inventory-units.mjs';
import "../../injection-workspace.css";
import "../../design-system.css";
import "../../reports-uiux.css";
import '../../components/collection-filter-status.css';
import {SortableTable} from '../../components/SortableTable';
import {BomInjectionWorkbookReference} from '../../components/BomInjectionWorkbookReference';
import { displayDigits } from "../../lib/display-format.mjs";
import {safeBomAmount} from '../../lib/bom-amount.mjs';
import { bomReadiness } from "../../lib/definition-readiness.mjs";
import {
  FormEvent,
  lazy,
  Suspense,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";


import {
  normalizeSelectSearch,
} from "../../lib/select-search.mjs";






import type {FactoryUser,InventoryCatalogItem,CatalogProduct,BomRevision,BomLine} from './WorkspaceTypes';
import {useActionDialog,DataFeedback,userCan,formatNumber} from "./WorkspaceShared";
import {useMasterDefinitions} from './WorkspacePrivate';


function bomQuantityIssue(quantity: string, unit: string, item?: InventoryCatalogItem) {
  if(!quantity.trim())return "مقدار مصرف الزامی است.";
  const amount = item
    ? safeBomAmount({catalogItemId:item.id,quantity,unit,bomAuthoring:true},[item])
    : safeBomAmount({quantity, unit});
  return amount.valid && Number.isFinite(amount.amount) && amount.amount > 0
    ? "" : `مقدار مصرف باید عدد یا کسر معتبر، متناهی و بزرگ‌تر از صفر باشد. ${amount.reason}`;
}

type BomViewProps = {
  currentUser: FactoryUser;
  products: CatalogProduct[];
  revisions: BomRevision[];
  lines: BomLine[];
  catalogItems: InventoryCatalogItem[];
  onChanged: () => Promise<void>;
  loading: boolean;
  loadError: string;
  onRetry: () => void;
  linkedProductId?: string;
  onProductSelection?: (productId:string) => void;
};

export type BomTab = 'bom' | 'tree';
const bomTabs=[{id:'bom',label:'نسخه‌های BOM'},{id:'tree',label:'درخت محصول'}];
const AssemblyModuleDefinitions=lazy(()=>import('../AssemblyModuleDefinitions').then(result=>({default:result.AssemblyModuleDefinitions})));

export function BomWorkspace({tab,productId,canViewBom,canViewTree,onTabChange,onProductSelection,...bom}:Omit<BomViewProps,'linkedProductId'|'onProductSelection'>&{
  tab:BomTab;
  productId:string;
  canViewBom:boolean;
  canViewTree:boolean;
  onTabChange:(tab:BomTab,productId?:string)=>Promise<boolean>;
  onProductSelection:(productId:string)=>void;
}) {
  if(!canViewBom&&!canViewTree)return null;
  const active=canViewTree&&(tab==='tree'||!canViewBom)?'tree':'bom';
  const tabs=bomTabs.filter(item=>item.id==='tree'?canViewTree:canViewBom);
  return <section>
    <WorkspaceSubnav label="محصولات و BOM" items={tabs} active={active} onChange={next=>{if(next!==active)void onTabChange(next as BomTab);}}/>
    <div role="tabpanel" aria-label={tabs.find(item=>item.id===active)?.label}>
      {active==='tree'?<Suspense fallback={<p role="status">در حال دریافت درخت محصول…</p>}>
        <AssemblyModuleDefinitions userId={bom.currentUser.id} productTree initialProductId={productId}
          onProductSelection={onProductSelection} onOpenBom={canViewBom?id=>void onTabChange('bom',id):undefined}/>
      </Suspense>:<BomView {...bom} linkedProductId={productId} onProductSelection={onProductSelection}/>}
    </div>
  </section>;
}

export function BomView({
  currentUser,
  products,
  revisions,
  lines,
  catalogItems,
  onChanged,
  loading,
  loadError,
  onRetry,
  linkedProductId,
  onProductSelection,
}: BomViewProps) {
  const { active: activeDefinitions } = useMasterDefinitions();
  const { openDialog, dialogNode } = useActionDialog();
  const unitDefinitions = activeDefinitions("unit");
  const variantDefinitions = activeDefinitions("product_variant");
  const [query, setQuery] = useState("");
  const [selectedProductId, setSelectedProductId] = useDraftState('bom-context','productId',"");
  const [selectedRevisionId, setSelectedRevisionId] = useDraftState(`bom-context:${selectedProductId}`,'revisionId',"");
  const deepLinkApplied=useRef('');
  useEffect(()=>{
    const linkedId=linkedProductId??new URLSearchParams(window.location.search).get('productId');
    if(deepLinkApplied.current===linkedId)return;
    if(!linkedId||!products.some(product=>product.id===linkedId&&product.isActive))return;
    deepLinkApplied.current=linkedId;
    setSelectedProductId(linkedId);
  },[products,linkedProductId,setSelectedProductId]);
  const [productPickerOpen, setProductPickerOpen] = useState(false);
  const [productPickerQuery, setProductPickerQuery] = useState("");
  const [notice, setNotice] = useState("");
  const [catalogPickerLineId, setCatalogPickerLineId] = useState("");
  const [catalogPickerQuery, setCatalogPickerQuery] = useState("");
  const [newLineCatalogPickerOpen, setNewLineCatalogPickerOpen] = useState(false);
  const [newLineCatalogPickerQuery, setNewLineCatalogPickerQuery] = useState("");
  const [addingLine, setAddingLine] = useState(false);
  const addingLineRef = useRef(false);
  const visibleNewLineCatalogItems = catalogItems.filter(item => {
    if (!item.isActive) return false;
    const needle = normalizeSelectSearch(newLineCatalogPickerQuery);
    return !needle || normalizeSelectSearch(`${item.code} ${item.name} ${item.category || ""}`).includes(needle);
  });
  const addLineQuantityErrorId = useId();
  const isManager =
    userCan(currentUser, "bom", "record") ||
    userCan(currentUser, "bom", "edit");
  const selectedProduct =
    products.find((product) => product.id === selectedProductId);
  const ownerCanCopyArchive=currentUser.id===BOM_OWNER_ID&&userCan(currentUser,'bom','edit');
  const productRevisions = revisions.filter(
    (revision) => revision.productId === selectedProduct?.id && (revision.status !== 'archived'||ownerCanCopyArchive),
  );
  const activeRevision =
    productRevisions.find((revision) => revision.id === selectedRevisionId) ||
    productRevisions.find((revision) => revision.status === "active") ||
    productRevisions.find(revision=>revision.status!=='archived')||productRevisions[0];
  const archiveSource=activeRevision?.status==='archived';
  const inactiveProduct=Boolean(selectedProduct&&!selectedProduct.isActive);
  const archiveDraft=Boolean(activeRevision?.amendmentSourceId&&productRevisions.some(r=>r.id===activeRevision.amendmentSourceId&&r.status==='archived'));
  const archiveStatus=productRevisions.some(r=>r.status==='active')?'available':'active';
  const addLineDraftId=`bom-add-line:${activeRevision?.id||'none'}`;
  const catalogLinkDraftId=`bom-catalog-links:${activeRevision?.id||'none'}`;
  const catalogLinkDraftActions=useDraftActions(catalogLinkDraftId);
  const [catalogLinkDrafts,setCatalogLinkDrafts]=useDraftState<Record<string,string>>(catalogLinkDraftId,'links',{});
  // eslint-disable-next-line react-hooks/refs -- ref is intentionally synchronized during render so stable callbacks see the latest value; deferring it to an effect would change update timing
  const catalogLinkDraftRef=useRef(catalogLinkDrafts);catalogLinkDraftRef.current=catalogLinkDrafts;
  const [newLineCatalogItemId, setNewLineCatalogItemId] = useDraftState(addLineDraftId,'catalogItemId',"");
  const [addLineUnit, setAddLineUnit] = useDraftState(addLineDraftId,'unit',"");
  const [addLineQuantity, setAddLineQuantity] = useDraftState(addLineDraftId,'quantity',"");
  const selectedNewLineCatalogItem = catalogItems.find(item => item.id === newLineCatalogItemId);
  const effectiveAddUnit=addLineUnit || selectedNewLineCatalogItem?.baseUnit || "";
  const addLineQuantityError = bomQuantityIssue(addLineQuantity,effectiveAddUnit,selectedNewLineCatalogItem);
  useEffect(() => {
    setNewLineCatalogPickerOpen(false);
    setNewLineCatalogPickerQuery("");
  }, [activeRevision?.id]);
  const canEditRevision = isManager && activeRevision?.canEdit === true;
  const canEditRevisionMetadata=isManager&&(activeRevision?.canEditMetadata===true||canEditRevision);
  const canCreateRevision = isManager && selectedProduct?.canCreateRevision === true;
  const canOpenEditableCopy=ownerCanCopyArchive&&canCreateRevision&&activeRevision&&!activeRevision.amendmentSourceId&&(archiveSource||inactiveProduct||activeRevision.isUsed);
  const rows = lines.filter(
    (line) =>
      line.bomRevisionId === activeRevision?.id &&
      normalizeSelectSearch(`${line.section} ${line.itemName} ${line.itemCode}`).includes(normalizeSelectSearch(query)),
  );
  const visibleProducts = products.filter((product) => {
    const needle = normalizeSelectSearch(productPickerQuery);
    return !needle || normalizeSelectSearch(
      `${product.name} ${product.code} ${product.variant} ${product.family}`,
    ).includes(needle);
  });

  const definitionIssues = useMemo(() => bomReadiness(
    lines.filter(line => line.bomRevisionId === activeRevision?.id), catalogItems, {productCode:selectedProduct?.code||''},
  ), [lines, activeRevision?.id, catalogItems, selectedProduct?.code]);

  const selectBomProduct = (productId: string) => {
    setSelectedProductId(productId);
    onProductSelection?.(productId);
    setProductPickerOpen(false);
    setProductPickerQuery("");
  };

  const mutate = async (payload: Record<string, unknown>) => {
    const response = await fetch("/api/catalog", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = (await response.json()) as {
      error?: string;
      createdRevisionId?: string;
      products?: CatalogProduct[];
      revisions?: BomRevision[];
      lines?: BomLine[];
    };
    if (!response.ok) throw new Error(data.error || "ذخیره انجام نشد.");
    await onChanged();
    return data;
  };
  const addProduct = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    try {
      const data = await mutate({
        action: "create-product",
        code: form.get("code"),
        name: form.get("name"),
        family: form.get("family"),
        variant: form.get("variant"),
      });
      const createdProduct = data.products?.find(
        (product) => product.code === String(form.get("code") || "").toUpperCase(),
      );
      markFormCommitted(formElement);
      if (createdProduct) setSelectedProductId(createdProduct.id);
      setNotice("محصول جدید ثبت شد؛ اکنون می‌توانید برای آن BOM بسازید.");
      formElement.reset();
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "ثبت محصول انجام نشد.",
      );
    }
  };
  const addRevision = async (plannedAmendment=false) => {
    if (!selectedProduct || !canCreateRevision) return;
    const existing=plannedAmendment&&activeRevision&&productRevisions.find(revision=>revision.amendmentSourceId===activeRevision.id);
    if(existing){setSelectedRevisionId(existing.id);return;}
    const values = await openDialog({
      draftId:`bom-create-revision:${selectedProduct.id}:${plannedAmendment?activeRevision?.id:"new"}`,
      title: archiveSource?"ساخت نسخهٔ قابل ویرایش از بایگانی":plannedAmendment?"اصلاح BOM برنامه":"ایجاد BOM جدید",
      description: archiveSource?"اقلام نسخهٔ بایگانی در یک پیش‌نویس کپی می‌شوند. پس از بررسی اقلام و واحدها می‌توانید انتشار را جداگانه تأیید کنید.":plannedAmendment?"ابتدا ردیف‌ها را در پیش‌نویس ویرایش کنید. با ثبت نهایی، اصلاحات برای مقدار باقی‌ماندهٔ برنامه‌ها و دستورهای باز مرتبط با این نسخه اعمال می‌شود.":activeRevision
        ? `قطعات «${activeRevision.bomName || `BOM ${activeRevision.revisionNo}`}» برای «${selectedProduct.name}» کپی می‌شوند؛ سپس می‌توانید منبع هر ردیف را تعیین، ردیف اضافه یا حذف کنید.`
        : `نسخه جدید و خالی برای «${selectedProduct.name}» ساخته می‌شود.`,
      confirmLabel: plannedAmendment?"باز کردن پیش‌نویس":"ایجاد BOM",
      fields: [
        ...(selectedProduct.requiresManagementChange||archiveSource||inactiveProduct ? [{name:"changeReason",label:archiveSource?"علت ساخت نسخه از بایگانی":"علت استثنای تغییر BOM با تأیید مدیر",required:true,type:"textarea" as const}] : []),
        {
          name: "bomName",
          label: "نام BOM",
          value: plannedAmendment?activeRevision?.bomName:`BOM ${productRevisions.length + 1}`,
          required: true,
        },
        {
          name: "notes",
          label: "توضیحات نسخه",
          value: activeRevision?.notes || activeRevision?.sourceName || "",
          placeholder: "اختیاری؛ دلیل یا نکته مهم این BOM",
          type: "textarea",
        },
      ],
    });
    if (!values?.bomName.trim()) return;
    try {
      const data = await mutate({
        action: "create-revision",
        productId: selectedProduct.id,
        sourceRevisionId: activeRevision?.id || "",
        asAlternative:Boolean(activeRevision),
        ...(plannedAmendment?{plannedAmendment:true}:{}),
        bomName: values.bomName.trim(),
        sourceName: plannedAmendment?activeRevision?.sourceName||"":"",
        notes: values.notes,
        changeReason: values.changeReason || "",
      });
      markFormCommitted(values);
      const createdRevision = data.revisions
        ?.filter((revision) => revision.productId === selectedProduct.id)
        .sort((first, second) => second.revisionNo - first.revisionNo)[0];
      setSelectedRevisionId(data.createdRevisionId || createdRevision?.id || "");
      setNotice(
        plannedAmendment?"پیش‌نویس آمادهٔ ویرایش ردیف‌هاست.":activeRevision
          ? `«${values.bomName.trim()}» با قطعات نسخه قبلی ساخته شد؛ اکنون منبع ردیف‌ها را بررسی کنید.`
          : `«${values.bomName.trim()}» ساخته شد و نسخه فعال محصول است.`,
      );
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "ایجاد BOM انجام نشد.",
      );
    }
  };
  const publishAmendment = async () => {
    if(!activeRevision?.amendmentSourceId||!canEditRevision)return;
    const confirmation=await openDialog({
      title:archiveDraft?"انتشار پیش‌نویس برگرفته از بایگانی":"اعمال اصلاح BOM",
      description:archiveDraft?`نسخهٔ بازبینی‌شده به‌عنوان ${archiveStatus==='active'?'اولین BOM فعال این محصول':'یک BOM جایگزین برای این محصول'} منتشر می‌شود. اصلاح فقط برای باقیماندهٔ برنامه‌ها و دستورهای بازی اعمال می‌شود که مستقیماً به نسخهٔ بایگانی وصل‌اند.`:`اصلاح «${activeRevision.bomName}» روی مقدار باقی‌ماندهٔ برنامه‌ها و دستورهای باز مرتبط با این نسخه اعمال می‌شود. تولید و مصرف ثبت‌شده با نسخهٔ قبلی قابل پیگیری است.`,
      confirmLabel:archiveDraft?"انتشار نسخهٔ بازبینی‌شده":"ثبت نهایی اصلاح BOM",
    });
    if(!confirmation)return;
    try{
      await mutate({action:'publish-planned-bom-edit',revisionId:activeRevision.id,expectedVersion:activeRevision.amendmentVersion,...(archiveDraft?{archiveStatus}:{})});
      setNotice('اصلاح BOM ثبت شد و برای باقیماندهٔ برنامه‌های مرتبط اعمال شد.');
    }catch(error){setNotice(error instanceof Error?error.message:'اعمال اصلاح انجام نشد.');}
  };
  const editRevision = async () => {
    if (!activeRevision || !canEditRevisionMetadata) return;
    const values = await openDialog({
      draftId:`bom-edit-revision:${activeRevision.id}`,
      title: "ویرایش مشخصات BOM",
      description:
        "نام و توضیحات نسخه تغییر می‌کند؛ ردیف‌های BOM دست‌نخورده می‌مانند.",
      confirmLabel: "ذخیره ویرایش",
      fields: [
        {
          name: "bomName",
          label: "نام BOM",
          value: activeRevision.bomName || `BOM ${activeRevision.revisionNo}`,
          required: true,
        },
        {
          name: "notes",
          label: "توضیحات نسخه",
          type: "textarea",
          value: activeRevision.notes || activeRevision.sourceName,
        },
      ],
    });
    if (!values?.bomName.trim()) return;
    try {
      await mutate({
        action: activeRevision.canEditMetadata?'update-revision-label':'update-revision',
        expectedMetadataRevision:activeRevision.metadataRevision||0,
        revisionId: activeRevision.id,
        bomName: values.bomName.trim(),
        notes: values.notes,
      });
      markFormCommitted(values);
      setNotice("نام و مشخصات BOM ویرایش شد.");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "ویرایش BOM انجام نشد.",
      );
    }
  };
  const deleteRevision = async () => {
    if (!activeRevision || !canEditRevision) return;
    const confirmed = await openDialog({
      title: "حذف BOM",
      description: `BOM «${activeRevision.bomName || activeRevision.revisionNo}» و ردیف‌های آن حذف می‌شود. سوابق تولید ثبت‌شده تغییر نمی‌کنند.`,
      confirmLabel: "حذف BOM",
      tone: "danger",
    });
    if (!confirmed) return;
    try {
      await mutate({
        action: "delete-revision",
        revisionId: activeRevision.id,
      });
      setNotice(
        "BOM حذف شد؛ اگر نسخه دیگری وجود داشته باشد، آخرین نسخه فعال شد.",
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "حذف BOM انجام نشد.");
    }
  };
  const deleteProduct = async () => {
    if (!selectedProduct) return;
    const confirmed = await openDialog({
      title: "حذف کامل محصول",
      description: `محصول «${selectedProduct.name}» و تمام BOMهای آن از کاتالوگ حذف می‌شود؛ سوابق تولید ثبت‌شده باقی می‌مانند.`,
      confirmLabel: "حذف محصول",
      tone: "danger",
    });
    if (!confirmed) return;
    try {
      await mutate({ action: "delete-product", productId: selectedProduct.id });
      setSelectedProductId("");
      setNotice("محصول و BOMهای آن از کاتالوگ حذف شد.");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "حذف محصول انجام نشد.",
      );
    }
  };
  const changeProductStatus = async (product: CatalogProduct) => {
    const restore = !product.isActive;
    if (!restore) {
      const confirmed = await openDialog({
        title: "غیرفعال‌کردن محصول",
        description: `«${product.name}» از انتخاب‌های عملیاتی جدید کنار گذاشته می‌شود؛ سوابق و BOM آن محفوظ می‌مانند.`,
        confirmLabel: "غیرفعال شود",
        tone: "danger",
      });
      if (!confirmed) return;
    }
    try {
      await mutate({
        action: restore ? "restore-product" : "deactivate-product",
        productId: product.id,
      });
      setNotice(
        restore
          ? "محصول دوباره فعال شد."
          : "محصول غیرفعال شد و سوابق آن باقی ماند.",
      );
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "تغییر وضعیت محصول انجام نشد.",
      );
    }
  };
  const addLine = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (addingLineRef.current || !activeRevision || !canEditRevision) return;
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    if(bomQuantityIssue(String(form.get("quantity") || ""),String(form.get("unit") || ""),selectedNewLineCatalogItem))return;
    addingLineRef.current = true;
    setAddingLine(true);
    try {
      await mutate({
        action: "add-line",
        bomRevisionId: activeRevision.id,
        section: form.get("section"),
        itemName: form.get("itemName"),
        itemCode: form.get("itemCode"),
        catalogItemId: form.get("catalogItemId"),
        quantity: form.get("quantity"),
        unit: form.get("unit"),
        notes: form.get("notes"),
      });
      setNotice(activeRevision.amendmentSourceId?"قلم به پیش‌نویس اصلاح BOM اضافه شد.":"قلم به BOM فعال اضافه شد.");
      markFormCommitted(formElement);
      formElement.reset();
      setNewLineCatalogItemId("");
      setAddLineUnit("");
      setAddLineQuantity("");
      setNewLineCatalogPickerOpen(false);
      setNewLineCatalogPickerQuery("");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "ثبت قلم انجام نشد.");
    } finally {
      addingLineRef.current = false;
      setAddingLine(false);
    }
  };
  const editLine = async (line: BomLine) => {
    const linkedCatalogItem = catalogItems.find((item) => item.id === line.catalogItemId);
    const noteText=String(line.notes||'').trimStart();
    const structuredNotes=noteText.startsWith('{')||noteText.startsWith('[');
    const currentUnit = line.unit || linkedCatalogItem?.baseUnit || "";
    const unitOptions = [...new Set([...unitDefinitions.map(row => row.name), currentUnit].filter(Boolean))];
    const values = await openDialog({
      draftId:`bom-edit-line:${line.id}`,
      title: "ویرایش ردیف BOM",
      description: linkedCatalogItem
        ? `کالای مرجع: ${linkedCatalogItem.name} (${linkedCatalogItem.code}). برای تعویض کالا، «کالای مرکزی» همین ردیف را در جدول انتخاب کنید.`
        : `ویرایش «${line.itemName}» در نسخه انتخاب‌شده`,
      confirmLabel: "ذخیره ردیف",
      fields: [
        { name: "section", label: "گروه", value: line.section },
        ...(!linkedCatalogItem?[
          {name:"itemName",label:"شرح قلم",value:line.itemName,required:true},
          {name:"itemCode",label:"کد مهندسی / گرید",value:line.itemCode},
        ]:[]),
        {
          name: "quantity",
          label: "مقدار مصرف",
          value: line.quantity,
          required: true,
          validate: (value, values) => {
            if (!linkedCatalogItem) return bomQuantityIssue(value, values.unit || "");
            const amount = safeBomAmount({...line,quantity:value,unit:values.unit,bomAuthoring:true},[linkedCatalogItem]);
            return amount.valid && Number.isFinite(amount.amount) && amount.amount > 0
              ? "" : `مقدار مصرف باید معتبر، متناهی و بزرگ‌تر از صفر باشد. ${amount.reason}`;
          },
        },
        { name: "unit", label: "واحد", value: currentUnit, required: true, type: "select", options: unitOptions },
        ...(!structuredNotes?[{name:"notes",label:"توضیح ردیف",type:"textarea" as const,value:line.notes||""}]:[]),
      ],
    });
    if(!values)return;
    const itemName=(linkedCatalogItem?.name||values.itemName||"").trim();
    if(!itemName)return;
    try {
      await mutate({
        action: "update-line",
        lineId: line.id,
        section: values.section,
        itemName,
        itemCode: linkedCatalogItem?.code||values.itemCode,
        catalogItemId: line.catalogItemId,
        quantity: values.quantity,
        unit: values.unit,
        explicitConsumptionUnit: true,
        notes: values.notes ?? line.notes,
      });
      markFormCommitted(values);
      setNotice("ردیف BOM ویرایش شد.");
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "ویرایش ردیف انجام نشد.",
      );
    }
  };
  const deleteLine = async (line: BomLine) => {
    const confirmed = await openDialog({
      title: "حذف ردیف BOM",
      description: `ردیف «${line.itemName}» از نسخه فعال حذف می‌شود.`,
      confirmLabel: "حذف ردیف",
      tone: "danger",
    });
    if (!confirmed) return;
    try {
      await mutate({ action: "delete-line", lineId: line.id });
      setNotice("ردیف از BOM حذف شد.");
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "حذف ردیف انجام نشد.");
    }
  };
  const updateCatalogLink = async (line: BomLine, catalogItemId: string) => {
    const catalogItem = catalogItems.find((item) => item.id === catalogItemId);
    setCatalogLinkDrafts((drafts) => ({ ...drafts, [line.id]: catalogItemId }));
    try {
      let quantity = line.quantity;
      let unit = catalogItem?.baseUnit || line.unit || "";
      if (catalogItem?.baseUnit && catalogItem.baseUnit !== line.unit) {
        const amount = safeBomAmount({ ...line, catalogItemId, bomAuthoring: true }, [catalogItem]);
        if (amount.valid && Number.isFinite(amount.amount) && amount.amount > 0 && (amount.conversion || amount.unitBasis === "SI")) {
          quantity = String(amount.amount);
          unit = catalogItem.baseUnit;
        } else {
          unit = line.unit;
        }
      }
      await mutate({
        action: "update-line",
        lineId: line.id,
        section: line.section,
        itemName: catalogItem?.name || line.itemName,
        itemCode: catalogItem?.code || line.itemCode,
        catalogItemId,
        quantity,
        unit,
        notes: line.notes,
      });
      const next={...catalogLinkDraftRef.current};delete next[line.id];setCatalogLinkDrafts(next);
      if(!Object.keys(next).length)catalogLinkDraftActions.commit();
      setNotice(
        catalogItemId
          ? "کالای مرکزی و کد یکتای انبار به ردیف BOM متصل شد."
          : "اتصال کالای مرکزی از ردیف BOM برداشته شد.",
      );
    } catch (error) {
      setNotice(
        error instanceof Error ? error.message : "اتصال کالای مرکزی انجام نشد.",
      );
    }
  };

  return (
    <section>
      <div className="welcome-row compact">
        <div>
          <p className="eyebrow">کاتالوگ محصول و BOM نسخه‌ای</p>
          <h1>
            {selectedProduct ? `BOM ${selectedProduct.name}` : "BOM محصولات"}
          </h1>
          <p className="muted">
            هر نسخه مستقل نگهداری می‌شود؛ حذف، فقط تنظیمات کاتالوگ را پاک می‌کند
            و نسخه‌های استفاده‌شده قفل و سوابق ثبت‌شده محفوظ‌اند.
          </p>
        </div>
        <span className="revision-chip">
          {activeRevision
            ? activeRevision.bomName || `BOM ${activeRevision.revisionNo}`
            : "نیازمند BOM"}
        </span>
      </div>
      {activeRevision?.status==='draft'&&<div className="notice">این BOM پیش‌نویسِ نیازمند تکمیل است؛ فعلاً در دستور تولید قابل انتخاب نیست.</div>}
      <DataFeedback
        loading={loading && !products.length}
        error={loadError}
        onRetry={onRetry}
        label="کاتالوگ محصول و BOM"
      />
      {!loading && !loadError && activeRevision && <details className="panel">
        <summary>موارد نیازمند تکمیل در این BOM · {formatNumber(definitionIssues.length)} ردیف</summary>
        <p className="form-hint">این بررسی، اتصال کالا و خوانایی مقدار و واحد را نشان می‌دهد. تأیید فرمول ساخت و تبدیل واحد باید براساس سند کارخانه انجام شود.</p>
        {definitionIssues.length ? definitionIssues.map(issue => <div key={issue.id}>
          <b>{issue.section} · {issue.itemName}</b>
          <ul>{issue.reasons.map(reason => <li key={reason}>{reason}</li>)}</ul>
        </div>) : <p>در بررسی اتصال و قالب مقدار/واحد، موردی پیدا نشد؛ این نتیجه تأیید صحت فرمول ساخت نیست.</p>}
      </details>}
      <section className="bom-mobile-product-picker" aria-label="انتخاب محصول برای مدیریت BOM">
        <span>انتخاب محصول</span>
        <button
          type="button"
          className="bom-product-picker-toggle"
          aria-expanded={productPickerOpen}
          onClick={() => {
            setProductPickerOpen((open) => !open);
          }}
        >
          <b>{selectedProduct?.name || "انتخاب محصول"}</b>
          <small>{selectedProduct ? `${selectedProduct.code} · ${selectedProduct.variant}` : ""}</small>
          <i aria-hidden="true">{productPickerOpen ? "⌃" : "⌄"}</i>
        </button>
        {productPickerOpen && (
          <div className="bom-product-picker-menu">
            <input
              aria-label="جست‌وجوی محصول BOM"
              value={productPickerQuery}
              onChange={(event) => setProductPickerQuery(event.target.value)}
              placeholder="جست‌وجوی نام یا کد محصول…"
              autoComplete="off"
            />
            <div role="listbox" className="bom-product-picker-results">
              {visibleProducts.length ? visibleProducts.map((product) => (
                <button
                  key={product.id}
                  type="button"
                  role="option"
                  aria-selected={selectedProduct?.id === product.id}
                  className={selectedProduct?.id === product.id ? "selected" : ""}
                  onClick={() => selectBomProduct(product.id)}
                >
                  <b>{product.name}</b>
                  <small>{<bdi dir="ltr">{product.code}</bdi>} · {product.variant}</small>
                </button>
              )) : <p>محصولی با این عبارت پیدا نشد.</p>}
            </div>
          </div>
        )}
      </section>
      <div className="bom-layout">
        <article className="panel bom-tree">
          <div className="panel-head">
            <div>
              <h3>محصولات</h3>
              <p>محصول موردنظر را انتخاب کنید.</p>
            </div>
          </div>
          <div className="tree">
            {products.length ? products.map((product) => (
              <button
                type="button"
                className={`tree-node level-0 ${selectedProduct?.id === product.id ? "active" : ""}`}
                key={product.id}
                onClick={() => setSelectedProductId(product.id)}
              >
                <span>{product.bomStatus === "ready" ? "✓" : "!"}</span>
                <b>{product.name}</b>
                <small>
                  {<bdi dir="ltr">{product.code}</bdi>} · {product.variant} ·{" "}
                  {product.bomStatus === "ready" ? "BOM آماده" : product.bomStatus === "needs_review" ? "ردیف‌های BOM نیازمند تکمیل" : "نیازمند BOM"}
                </small>
              </button>
            )) : !loading && !loadError && (
              <p className="empty-tree">هنوز محصولی تعریف نشده است؛ ابتدا محصول جدید را ثبت کنید.</p>
            )}
          </div>
        </article>
        <article className="panel bom-table">
          <div className="panel-head">
            <div>
              <h3>
                {activeRevision
                  ? `اقلام ${activeRevision.bomName || `BOM ${activeRevision.revisionNo}`}`
                  : "اقلام BOM"}
              </h3>
              {activeRevision ? <details className="bom-notes"><summary>شرح و منبع BOM</summary><p>{activeRevision.notes || activeRevision.sourceName || "شرح تکمیلی ثبت نشده است."}</p></details> : <p>{loading ? "در حال دریافت BOM…" : loadError ? "دریافت BOM انجام نشد." : "برای این مدل BOM آماده نشده است."}</p>}
            </div>
            <div className="row-actions">
              {isManager && !archiveSource && !inactiveProduct && (
                <button
                  type="button"
                  className="primary"
                  onClick={() => void addRevision()}
                  disabled={!canCreateRevision}
                >
                  ＋ BOM جدید
                </button>
              )}
              {canEditRevision && activeRevision && (
                <button type="button" className="secondary" onClick={() => {
                  const form = document.getElementById("bom-add-line");
                  form?.scrollIntoView({ behavior: "smooth", block: "center" });
                  form?.querySelector<HTMLInputElement>('input[name="section"]')?.focus({ preventScroll: true });
                }}>＋ افزودن ردیف</button>
              )}
              {archiveSource && ownerCanCopyArchive && canCreateRevision && <button type="button" className="primary" onClick={()=>void addRevision(true)}>ساخت نسخهٔ قابل ویرایش از بایگانی</button>}
              {!archiveSource && (activeRevision?.isUsed||inactiveProduct) && activeRevision && !activeRevision.amendmentSourceId && canCreateRevision && (
                <button type="button" className="row-edit" onClick={() => void addRevision(true)}>ویرایش BOM برنامه</button>
              )}
              {activeRevision?.amendmentSourceId&&inactiveProduct&&<p role="status">این محصول غیرفعال است. پیش‌نویس برای بازبینی قابل ویرایش است.</p>}
              {activeRevision?.amendmentSourceId&&!inactiveProduct&&canEditRevision&&<button type="button" className="primary" onClick={()=>void publishAmendment()}>{archiveDraft?'انتشار نسخهٔ بازبینی‌شده':'اعمال اصلاح بر باقیماندهٔ برنامه'}</button>}
              {productRevisions.length > 0 && (
                <label className="bom-revision-picker">
                  انتخاب BOM
                  <select
                    aria-label="انتخاب BOM"
                    data-searchable-select="false"
                    data-native-select="true"
                    value={activeRevision?.id || ""}
                    onChange={(event) =>
                      setSelectedRevisionId(event.target.value)
                    }
                  >
                    {productRevisions.map((revision) => (
                      <option key={revision.id} value={revision.id}>
                        {revision.bomName || "BOM"} · نسخه {formatNumber(revision.revisionNo)}
                        {revision.amendmentSourceId?" (پیش‌نویس اصلاح)":revision.status === "active" ? " (فعال)" : revision.status==='archived'?' (بایگانی)':revision.status==='available'?' (جایگزین)':' (پیش‌نویس)'}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <input
                className="search"
                placeholder="جست‌وجوی قلم…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {canEditRevisionMetadata && activeRevision && (
                <>
                  <button
                    type="button"
                    className="row-edit"
                    onClick={() => void editRevision()}
                  >
                    ویرایش نام BOM
                  </button>
                  {canEditRevision&&<button
                    type="button"
                    className="row-delete"
                    onClick={() => void deleteRevision()}
                  >
                    حذف BOM
                  </button>}
                </>
              )}
            </div>
          </div>
          {!archiveSource && activeRevision?.isUsed && canCreateRevision && <p className="inline-notice" role="status">این نسخه در برنامه یا تولید استفاده شده است. از «ویرایش BOM برنامه» می‌توانید ردیف‌های آن را در یک پیش‌نویس اصلاح و برای باقیماندهٔ برنامه اعمال کنید.</p>}
          <DraftForm draftId={catalogLinkDraftId} onSubmit={event=>event.preventDefault()}><div className="responsive-table">
            <SortableTable className="mobile-card-table bom-lines-table">
              <thead>
                <tr>
                  <th>گروه</th>
                  <th>شرح قلم</th>
                  <th>کد یکتای کالا / گرید</th>
                  <th>کالای مرکزی انبار</th>
                  <th>مقدار مصرف</th>
                  {(canEditRevision||canOpenEditableCopy) && <th>عملیات</th>}
                </tr>
              </thead>
              <tbody>
                {rows.length ? (
                  rows.map((row) => {
                    const linked = catalogItems.find(
                      (item) => item.id === row.catalogItemId,
                    );
                    return (
                      <tr key={row.id}>
                        <td data-label="گروه">{row.section}</td>
                        <td data-label="شرح قلم">
                          <b>{row.itemName}</b>
                        </td>
                        <td data-label="کد یکتای کالا / گرید">
                          {row.itemCode || "—"}
                        </td>
                        <td data-label="کالای مرکزی انبار">
                          {canEditRevision ? (
                            <div className="bom-catalog-picker">
                              <button
                                type="button"
                                className="bom-catalog-picker-toggle"
                                aria-expanded={catalogPickerLineId === row.id}
                                aria-label={`کالای مرکزی ${row.itemName}`}
                                onClick={() => {
                                  setCatalogPickerLineId((current) => current === row.id ? "" : row.id);
                                  setCatalogPickerQuery("");
                                }}
                              >
                                <span>
                                  <b>{linked ? `${linked.code} — ${linked.name}` : "نیازمند اتصال"}</b>
                                  {linked && <small>{linked.baseUnit}</small>}
                                </span>
                                <i aria-hidden="true">{catalogPickerLineId === row.id ? "⌃" : "⌄"}</i>
                              </button>
                              {catalogPickerLineId === row.id && (
                                <div className="bom-catalog-picker-menu">
                                  <input
                                    autoComplete="off"
                                    aria-label={`جست‌وجوی کالای مرکزی ${row.itemName}`}
                                    placeholder="جست‌وجوی کد یا نام کالا…"
                                    value={catalogPickerQuery}
                                    onChange={(event) => setCatalogPickerQuery(event.target.value)}
                                  />
                                  <div className="bom-catalog-picker-results" role="listbox">
                                    <button
                                      type="button"
                                      role="option"
                                      aria-selected={!linked}
                                      onClick={() => {
                                        setCatalogPickerLineId("");
                                        setCatalogPickerQuery("");
                                        void updateCatalogLink(row, "");
                                      }}
                                    >
                                      <b>نیازمند اتصال</b>
                                    </button>
                                    {catalogItems
                                      .filter((item) => {
                                        const needle = normalizeSelectSearch(catalogPickerQuery);
                                        return !needle || normalizeSelectSearch(`${item.code} ${item.name} ${item.category}`).includes(needle);
                                      })
                                      .map((item) => (
                                        <button
                                          key={item.id}
                                          type="button"
                                          role="option"
                                          aria-selected={item.id === (catalogLinkDrafts[row.id] ?? row.catalogItemId)}
                                          className={item.id === (catalogLinkDrafts[row.id] ?? row.catalogItemId) ? "selected" : ""}
                                          onClick={() => {
                                            setCatalogPickerLineId("");
                                            setCatalogPickerQuery("");
                                            void updateCatalogLink(row, item.id);
                                          }}
                                        >
                                          <b>{<bdi dir="ltr">{item.code}</bdi>} — {item.name}</b>
                                          <small>{item.baseUnit}{item.category ? ` · ${item.category}` : ""}</small>
                                        </button>
                                      ))}
                                  </div>
                                </div>
                              )}
                            </div>
                          ) : linked ? (
                            <>
                              <b>{<bdi dir="ltr">{linked.code}</bdi>}</b>
                              <small className="table-subline">
                                {linked.name}
                              </small>
                            </>
                          ) : (
                            <span className="status pending">
                              نیازمند اتصال
                            </span>
                          )}
                          {linked&&<BomInjectionWorkbookReference key={linked.id} catalogItemId={linked.id} partCode={linked.code}/>}
                        </td>
                        <td data-label="مقدار مصرف">
                          {displayDigits(row.quantity)} {row.unit || linked?.baseUnit}
                        </td>
                        {canOpenEditableCopy && <td data-label="عملیات"><button type="button" className="row-edit" onClick={()=>void addRevision(true)}>باز کردن پیش‌نویس برای ویرایش</button></td>}
                        {canEditRevision && (
                          <td data-label="عملیات">
                            <button
                              type="button"
                              className="row-edit"
                              aria-label={`ویرایش ${row.itemCode || "بدون کد"} — ${row.itemName} — ${row.section || "بدون گروه"}`}
                              onClick={() => void editLine(row)}
                            >
                              ویرایش
                            </button>
                            <button
                              type="button"
                              className="row-delete"
                              aria-label={`حذف ${row.itemCode || "بدون کد"} — ${row.itemName} — ${row.section || "بدون گروه"}`}
                              onClick={() => void deleteLine(row)}
                            >
                              حذف
                            </button>
                          </td>
                        )}
                      </tr>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan={canEditRevision||canOpenEditableCopy ? 6 : 5} className="empty-cell">
                      برای این محصول BOM آماده نیست.
                    </td>
                  </tr>
                )}
              </tbody>
            </SortableTable>
          </div>
          </DraftForm>{canEditRevision && activeRevision && (
            <DraftForm draftId={`bom-add-line:${activeRevision?.id||'none'}`}
              id="bom-add-line"
              key={`add-line-${activeRevision.id}`}
              className="bom-inline-line-form fields four"
              onSubmit={addLine}
            >
              <label>
                گروه
                <input name="section" placeholder="قطعات اصلی / مواد اولیه" disabled={addingLine} />
              </label>
              <div className="bom-add-line-picker">
                <span>کالای مرکزی / منبع</span>
                <input type="hidden" name="catalogItemId" value={newLineCatalogItemId} />
                <button type="button" className="secondary" disabled={addingLine}
                  aria-expanded={newLineCatalogPickerOpen}
                  onClick={() => setNewLineCatalogPickerOpen(open => !open)}>
                  {selectedNewLineCatalogItem ? `${selectedNewLineCatalogItem.code} — ${selectedNewLineCatalogItem.name}` : "انتخاب کالای مرکزی یا ثبت قلم دستی"}
                </button>
                {selectedNewLineCatalogItem&&<BomInjectionWorkbookReference key={selectedNewLineCatalogItem.id} catalogItemId={selectedNewLineCatalogItem.id} partCode={selectedNewLineCatalogItem.code}/>}
                {newLineCatalogPickerOpen && <div className="bom-catalog-picker">
                  <input type="search" aria-label="جست‌وجوی کالای مرکزی برای ردیف جدید BOM"
                    placeholder="جست‌وجوی کد، نام یا گروه کالا…" disabled={addingLine}
                    value={newLineCatalogPickerQuery} onChange={event => setNewLineCatalogPickerQuery(event.target.value)} />
                  <div className="bom-catalog-picker-results" role="listbox" aria-label="کالاهای مرکزی برای ردیف جدید BOM">
                    <button type="button" role="option" aria-selected={!newLineCatalogItemId} disabled={addingLine}
                      onClick={() => {setNewLineCatalogItemId("");setAddLineUnit("");setNewLineCatalogPickerOpen(false);}}>بدون اتصال مرکزی / قلم دستی</button>
                    {visibleNewLineCatalogItems.map(item => <button type="button" key={item.id} role="option"
                      aria-selected={item.id === newLineCatalogItemId} disabled={addingLine}
                      onClick={() => {setNewLineCatalogItemId(item.id);setAddLineUnit("");setNewLineCatalogPickerOpen(false);setNewLineCatalogPickerQuery("");}}>
                      <b><bdi dir="ltr">{item.code}</bdi> — {item.name}</b><small>{item.baseUnit}{item.category ? ` · ${item.category}` : ""}</small>
                    </button>)}
                    {!visibleNewLineCatalogItems.length && <p role="status">کالای فعالی مطابق جست‌وجو پیدا نشد.</p>}
                  </div>
                </div>}
              </div>
              <label>
                شرح قلم دستی
                <input
                  name="itemName"
                  placeholder="اگر منبع مرکزی انتخاب نشده" disabled={addingLine}
                />
              </label>
              <label>
                کد / گرید
                <input name="itemCode" disabled={addingLine} />
              </label>
              <label>
                مقدار
                <input name="quantity" type="text" required disabled={addingLine} value={addLineQuantity} onChange={event => setAddLineQuantity(event.target.value)} aria-invalid={Boolean(addLineQuantityError)} aria-describedby={addLineQuantityError ? addLineQuantityErrorId : undefined} />
                {addLineQuantityError && <small id={addLineQuantityErrorId} className="integer-field-error" role="alert">{addLineQuantityError}</small>}
              </label>
              <label>
                واحد
                <select
                  name="unit"
                  required
                  disabled={addingLine}
                  value={effectiveAddUnit}
                  onChange={(event) => setAddLineUnit(event.target.value)}
                >
                  <option value="">انتخاب واحد</option>
                  {[...new Set([...(unitDefinitions.length
                    ? unitDefinitions.map((row) => row.name)
                    : fallbackInventoryUnits),effectiveAddUnit].filter(Boolean))].map((unit) => (
                    <option key={unit}>{unit}</option>
                  ))}
                </select>
              </label>
              <label>توضیح ردیف<input name="notes" disabled={addingLine}/></label>
              <div className="form-actions">
                <button className="primary" type="submit" disabled={addingLine || Boolean(addLineQuantityError)}>
                  {addingLine ? "در حال ثبت ردیف…" : "＋ افزودن ردیف به همین BOM"}
                </button>
              </div>
            </DraftForm>
          )}
          <div className="bom-foot">
            <span>
              {rows.length.toLocaleString("fa-IR")} قلم در نسخه انتخاب‌شده
            </span>
            <b>
              {activeRevision
                ? `ثبت‌کننده: ${activeRevision.createdByName}`
                : ""}
            </b>
          </div>
        </article>
      </div>
      {isManager && (
        <div className="warehouse-admin-grid">
          <DraftForm draftId={'catalog-product:new'}
            className="panel warehouse-form bom-product-admin"
            onSubmit={addProduct}
          >
            <div className="panel-head">
              <div>
                <h3>مدیریت محصولات</h3>
                <p>
                  افزودن، غیرفعال‌کردن، بازگردانی و حذف محصول از همین بخش انجام
                  می‌شود.
                </p>
              </div>
            </div>
            <div className="fields two">
              <label>
                کد محصول
                <input name="code" placeholder="کد رسمی محصول" required />
              </label>
              <label>
                نام محصول
                <input
                  name="name"
                  placeholder="نام رسمی محصول"
                  required
                />
              </label>
              <label>
                خانواده
                <input name="family" placeholder="مثلاً تروکار" required />
              </label>
              <label>
                گونه
                <select name="variant">
                  {(variantDefinitions.length
                    ? variantDefinitions.map((row) => row.name)
                    : ["سینگل", "دوقلو", "اپتیک", "سایر"]
                  ).map((variant) => (
                    <option key={variant}>{variant}</option>
                  ))}
                </select>
              </label>
            </div>
            <div className="form-actions">
              <button className="secondary" type="submit">
                ثبت محصول
              </button>
              <button
                className="row-edit"
                type="button"
                onClick={() =>
                  selectedProduct && void changeProductStatus(selectedProduct)
                }
                disabled={!selectedProduct}
              >
                {selectedProduct?.isActive ? "غیرفعال‌کردن" : "بازگردانی"}
              </button>
              <button
                className="row-delete"
                type="button"
                disabled={!selectedProduct || Boolean(selectedProduct.requiresManagementChange)}
                onClick={() => void deleteProduct()}
              >
                حذف کامل محصول
              </button>
            </div>
          </DraftForm>
        </div>
      )}
      {notice && (
        <div className="toast">
          <span>✓</span>
          <div>
            <b>{notice}</b>
          </div>
        </div>
      )}
      {dialogNode}
    </section>
  );
}
