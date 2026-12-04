const { createHash } = require('node:crypto');
const { fail } = require('./security-context');
const { getDeductionCounts } = require('./payroll-calculation.mjs');

function profileSettings(profile) {
  const counts = getDeductionCounts(profile);
  return {
    annualSalary: profile.annualSalary ?? 0, salaryType: profile.salaryType ?? 'ANNUAL',
    bonus: profile.bonus ?? 0, nonTaxable: profile.nonTaxable ?? 200000,
    dependents: counts.dependents, childrenUnder20: counts.children,
    withholdingTaxRate: profile.withholdingTaxRate ?? '3.3',
    employmentInsuranceIncluded: profile.employmentInsuranceIncluded !== false,
    isSeveranceIncluded: profile.isSeveranceIncluded === true,
  };
}

function checkedSettings(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('invalid-argument', '급여 설정을 확인해 주세요.');
  const settings = profileSettings(value);
  if (Object.keys(value).length !== Object.keys(settings).length ||
      Object.keys(settings).some(key => value[key] !== settings[key]) ||
      ![settings.annualSalary, settings.bonus, settings.nonTaxable, settings.dependents, settings.childrenUnder20]
        .every(amount => Number.isSafeInteger(amount) && amount >= 0) ||
      settings.dependents > 100 || settings.childrenUnder20 >= settings.dependents ||
      !['ANNUAL', 'MONTHLY', 'IRREGULAR'].includes(settings.salaryType) ||
      !['3.3', '8.8'].includes(settings.withholdingTaxRate) || settings.isSeveranceIncluded) {
    fail('invalid-argument', '급여 금액과 공제 설정을 확인해 주세요.');
  }
  return settings;
}

// Older ledgers only contain gross pay. Keep a known bonus split when it reconciles.
function settingsForAmounts(settings, amounts, knownSplit = true) {
  const gross = amounts.monthlyGross;
  const sameGross = Math.floor(settings.annualSalary / 12) + settings.bonus === gross;
  const bonus = knownSplit || sameGross ? Math.min(settings.bonus, gross - amounts.nonTaxable) : 0;
  return {
    ...settings, bonus, nonTaxable: amounts.nonTaxable,
    annualSalary: sameGross && bonus === settings.bonus ? settings.annualSalary : (gross - bonus) * 12,
  };
}

function monthEntry(profile, previous, saved) {
  const defaults = profileSettings(profile);
  let values = defaults;
  if (saved) values = checkedSettings(saved);
  else if (previous) {
    values = settingsForAmounts(previous.payInput || defaults, previous.amounts, !!previous.payInput);
    if (!previous.payInput && previous.calculation.dependents) {
      values.dependents = previous.calculation.dependents;
      values.childrenUnder20 = previous.calculation.children;
    }
  }
  const baseline = createHash('sha256').update(JSON.stringify([defaults, values, !!saved])).digest('hex');
  return { values, baseline, source: saved ? 'saved' : previous ? 'previous' : 'profile',
    checkBonus: !!previous && !previous.payInput && !saved };
}

module.exports = { profileSettings, checkedSettings, settingsForAmounts, monthEntry };
