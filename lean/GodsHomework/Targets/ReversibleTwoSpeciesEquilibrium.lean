import Mathlib

namespace GodsHomework.Targets.ReversibleTwoSpeciesEquilibrium

/-- In the unit-rate reversible system A ⇌ B with total concentration one,
equilibrium requires equal concentrations and conservation of the total. -/
def isEquilibrium (a b : ℚ) : Prop := a + b = 1 ∧ b = a

/-- The fixed unit-rate, unit-mass instance has one positive equilibrium,
namely A = B = 1/2. This is a finite case of the broader CRNT agenda. -/
def reversibleTwoSpeciesHasUniquePositiveEquilibrium : Prop :=
  (∃ a b : ℚ, 0 < a ∧ 0 < b ∧ isEquilibrium a b) ∧
    ∀ a b : ℚ, 0 < a → 0 < b → isEquilibrium a b →
      a = 1 / 2 ∧ b = 1 / 2

end GodsHomework.Targets.ReversibleTwoSpeciesEquilibrium
