// tools/testcopy/seed-emb.mjs: invented Embellishments data (js/embellishments.js): colour library, article recipes, printing jobs.
// Shapes follow saveColor, _embSaveRecipe and the auto-job payload there (every key those writers set). Nothing real: invented articles, vendors and inks.
export function buildEmb(h) {
  const { ms, iso } = h;
  const out = { color_library: {}, article_recipes: {}, printing_jobs: {} };
  const colour = (id, colorName, hexApprox, pantoneCode, localInkName, inkType, supplierName, mixingNotes) => {
    out.color_library[id] = { colorName, pantoneCode, hexApprox, localInkName, inkType, supplierName, mixingNotes, status: 'active', createdBy: 'Ammar', createdAt: iso(-60), updatedAt: iso(-30), approvedBy: null, approvedAt: null };
  };
  colour('col-black', 'Coal Black', '#1A1A1A', 'Black 6 C', 'Test Black 101', 'rubber', 'Test Inks Co', 'Use as supplied.');
  colour('col-cream', 'Cream White', '#F2EAD7', '11-0602 TCX', 'Test Cream 202', 'plastisol', 'Test Inks Co', '90 parts white, 10 parts yellow.');
  colour('col-orbit', 'Orbit Blue', '#2B4C7E', '7694 C', 'Test Blue 303', 'puff', 'Sample Colour House', 'Add 2% hardener.');
  const recipe = (id, code, name, status, rate, tier, types, extra) => {
    out.article_recipes[id] = Object.assign({
      articleCode: code, articleName: name, brand: 'GROOVY', category: 'Hoodies', status, version: status === 'locked' ? 2 : 1, recipeOwner: 'ammar',
      lockedBy: status === 'locked' ? 'Ammar' : null, lockedAt: status === 'locked' ? iso(-20) : null, createdBy: 'Ammar', createdAt: iso(-40), updatedAt: iso(-20),
      images: { frontUrl: '', backUrl: '', placementGuideUrl: '', approvedPpSampleUrl: '', closeupUrls: [] },
      printing: { required: true, processTypes: types, complexityTier: tier, ratePerPiece: rate, rateSource: 'manual', rateMasterMatched: false, rateOverrideNote: '', rateEffectiveQuarter: 'Q2-2025', vendorName: '',
        placements: [{ position: 'Chest', widthCm: 20, heightCm: 12 }], pantones: [{ code: 'Black 6 C', name: 'Coal Black' }], instructionsEn: 'Invented instruction: centre on the chest, 8 cm below the neck seam.', instructionsUr: '' },
      trimsStore: { enabled: false, requiredItems: [] }, threadLogic: { enabled: false, items: [] }, labelsLogic: { enabled: false, items: [] }, rawMaterialLogic: { enabled: false, fabricType: '', consumption: '', notes: '' },
      qcSuggestions: [], changeHistory: [{ by: 'Ammar', at: iso(-40), action: 'saved', note: '' }].concat(status === 'locked' ? [{ by: 'Ammar', at: iso(-20), action: 'locked', note: '' }] : []),
    }, extra || {});
  };
  recipe('rec-gh901', 'GH901', 'Night Orbit Hoodie', 'locked', 38, 2, ['rubber']);
  recipe('rec-gt910', 'GT910', 'Kinder Tee', 'draft', 0, 1, []);
  recipe('rec-gh902', 'GH902', 'Meadow Zip Hoodie', 'locked', 45, 3, ['plastisol', 'puff']);
  const job = (id, po, code, name, recipeId, stage, sizes, x) => {
    const total = Object.values(sizes).reduce((a, b) => a + b, 0);
    out.printing_jobs[id] = Object.assign({
      poId: id, poNumber: po, articleCode: code, articleName: name, recipeId, processType: 'rubber', departmentType: 'inhouse_printing', vendorName: null,
      totalQty: total, sizeBreakdown: sizes, bundleDetails: '', plannedSizes: sizes, plannedTotal: total, actualSizes: null, actualTotal: 0, fabricIssues: [], cutMaster: '',
      complexityTier: 2, ratePerPiece: 38, priority: 'normal', currentStage: stage, status: 'active', assignedTo: 'asghar', qcIncharge: 'haris',
      createdBy: 'System (auto-PO)', createdAt: iso(-8), updatedAt: iso(-2), ppRequired: true, ppMode: 'repeat_article', ppAttempts: [], ppApprovalStatus: 'pending', ppApprovedBy: null, ppApprovedAt: null,
      bulkStartedAt: null, bulkCompletedAt: null, finalQcStatus: null, recipeWarning: '',
      handoff: { forwardedToBundlingBy: null, forwardedToBundlingAt: null, acceptedByZohaibAt: null, forwardedToStitchingBy: null, forwardedToStitchingAt: null, acceptedByWaqasAt: null, stitchingForwardedToQcAt: null },
      stageHistory: [{ stage: 'po_received', by: 'System', at: iso(-8), note: 'Auto-created when PO ' + po + ' cutting completed' }],
    }, x || {});
  };
  job('job-121', 'PO-121', 'GH902', 'Meadow Zip Hoodie', 'rec-gh902', 'bulk_printing', { S: 40, M: 80, L: 50, XL: 30 }, { ppApprovalStatus: 'approved', ppApprovedBy: 'ammar', ppApprovedAt: iso(-5), bulkStartedAt: iso(-4), processType: 'plastisol', ratePerPiece: 45, complexityTier: 3,
    stageHistory: [{ stage: 'po_received', by: 'System', at: iso(-8), note: 'Auto-created when PO PO-121 cutting completed' }, { stage: 'pp_approval', by: 'Asghar', at: iso(-6), note: '' }, { stage: 'bulk_printing', by: 'Asghar', at: iso(-4), note: '' }] });
  job('job-122', 'PO-122', 'GT910', 'Kinder Tee', 'rec-gt910', 'pp_approval', { S: 60, M: 120, L: 80, XL: 40 }, { recipeWarning: 'Recipe not locked yet', ppMode: 'new_article', ppAttempts: [{ n: 1, at: iso(-3), by: 'Asghar', status: 'submitted', note: 'Invented PP sample' }],
    stageHistory: [{ stage: 'po_received', by: 'System', at: iso(-8), note: 'Auto-created when PO PO-122 cutting completed' }, { stage: 'pp_sample', by: 'Asghar', at: iso(-4), note: '' }, { stage: 'pp_approval', by: 'Asghar', at: iso(-3), note: '' }] });
  return out;
}
