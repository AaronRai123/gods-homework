import GodsHomework.Targets.ReversibleTwoSpeciesEquilibrium

theorem GodsHomework.ProofSubmissions.BioOpen002ReversibleTwoSpeciesEquilibrium.solution : GodsHomework.Targets.ReversibleTwoSpeciesEquilibrium.reversibleTwoSpeciesHasUniquePositiveEquilibrium :=
by
  unfold GodsHomework.Targets.ReversibleTwoSpeciesEquilibrium.reversibleTwoSpeciesHasUniquePositiveEquilibrium
  constructor
  · refine ⟨(1 / 2 : ℚ), (1 / 2 : ℚ), ?_, ?_, ?_⟩
    · norm_num
    · norm_num
    · unfold GodsHomework.Targets.ReversibleTwoSpeciesEquilibrium.isEquilibrium
      constructor <;> norm_num
  · intro a b ha hb hEquilibrium
    unfold GodsHomework.Targets.ReversibleTwoSpeciesEquilibrium.isEquilibrium at hEquilibrium
    rcases hEquilibrium with ⟨hsum, heq⟩
    constructor <;> linarith
