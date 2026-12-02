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

def reversibleTwoSpeciesHasUniquePositiveEquilibrium : Prop :=
  ∀ kf kr total : ℚ,
    0 < kf → 0 < kr → 0 < total →
      hasUniquePositiveEquilibrium kf kr total

end GodsHomework.Targets.ReversibleTwoSpeciesEquilibrium
