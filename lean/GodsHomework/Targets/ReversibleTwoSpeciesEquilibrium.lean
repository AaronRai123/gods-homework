import Mathlib

namespace GodsHomework.Targets.ReversibleTwoSpeciesEquilibrium

/-- For A ⇌ B with positive forward/reverse rates and fixed positive total mass,
there is exactly one positive equilibrium in the compatibility class. -/
def hasUniquePositiveEquilibrium (kf kr total : ℚ) : Prop :=
  ∃ x y : ℚ,
    0 < x ∧ 0 < y ∧ x + y = total ∧ kf * y = kr * x ∧
      ∀ x' y' : ℚ,
        0 < x' → 0 < y' → x' + y' = total → kf * y' = kr * x' →
          x' = x ∧ y' = y

def canonicalAEquilibrium (kf kr total : ℚ) : ℚ := kf * total / (kf + kr)
def canonicalBEquilibrium (kf kr total : ℚ) : ℚ := kr * total / (kf + kr)

theorem reversibleTwoSpeciesHasUniquePositiveEquilibrium
    (kf kr total : ℚ) (hkf : 0 < kf) (hkr : 0 < kr) (htotal : 0 < total) :
    hasUniquePositiveEquilibrium kf kr total := by
  have hdenPos : 0 < kf + kr := add_pos hkf hkr
  have hden : kf + kr ≠ 0 := ne_of_gt hdenPos
  refine ⟨canonicalAEquilibrium kf kr total, canonicalBEquilibrium kf kr total, ?_, ?_, ?_, ?_, ?_⟩
  · unfold canonicalAEquilibrium
    exact div_pos (mul_pos hkf htotal) hdenPos
  · unfold canonicalBEquilibrium
    exact div_pos (mul_pos hkr htotal) hdenPos
  · unfold canonicalAEquilibrium canonicalBEquilibrium
    field_simp [hden]
    ring
  · unfold canonicalAEquilibrium canonicalBEquilibrium
    field_simp [hden]
    ring
  · intro x' y' hx' hy' hsum heq
    have hxmul : x' * (kf + kr) = kf * total := by nlinarith [heq, hsum]
    have hymul : y' * (kf + kr) = kr * total := by nlinarith [heq, hsum]
    constructor
    · unfold canonicalAEquilibrium
      field_simp [hden]
      nlinarith
    · unfold canonicalBEquilibrium
      field_simp [hden]
      nlinarith

end GodsHomework.Targets.ReversibleTwoSpeciesEquilibrium
