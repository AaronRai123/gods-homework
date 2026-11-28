import Mathlib

/-
This file pins the project to the Lean and Mathlib environment used by the
local managed checker. Network proofs remain exploratory until reviewed and
submitted through the separate authoritative-verification workflow.
-/

theorem sample_nat_add_comm (a b : Nat) : a + b = b + a := by
  omega
