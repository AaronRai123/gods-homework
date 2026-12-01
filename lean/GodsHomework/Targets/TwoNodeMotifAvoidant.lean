import Mathlib

namespace GodsHomework.Targets.TwoNodeMotifAvoidant

abbrev State := Fin 2 → Bool
abbrev Pattern := Fin 2 → Option Bool

-- Both variables use XNOR as their update function.
def updateRule (state : State) (_node : Fin 2) : Bool := decide (state 0 = state 1)

-- An asynchronous edge changes exactly one variable to its prescribed value.
def asynchronousStep (state next : State) : Prop :=
  ∃ node : Fin 2,
    next = Function.update state node (updateRule state node) ∧ next ≠ state

def inCube (pattern : Pattern) (state : State) : Prop :=
  ∀ node : Fin 2, pattern node = none ∨ pattern node = some (state node)

def trapSpace (pattern : Pattern) : Prop :=
  ∀ state : State, inCube pattern state →
    ∀ node : Fin 2, inCube pattern (Function.update state node (updateRule state node))

def subspace (small large : Pattern) : Prop :=
  ∀ state : State, inCube small state → inCube large state

def minimalTrapSpace (pattern : Pattern) : Prop :=
  trapSpace pattern ∧ ∀ smaller : Pattern, trapSpace smaller →
    subspace smaller pattern → subspace pattern smaller

def state00 : State := fun _ => false
def state01 : State := fun node => decide (node.val = 1)
def state10 : State := fun node => decide (node.val = 0)

def prototypicalComponent (state : State) : Prop :=
  state = state00 ∨ state = state01 ∨ state = state10

def closedComponent (component : State → Prop) : Prop :=
  ∀ state next : State, component state → asynchronousStep state next → component next

-- The component is strongly connected when every pair has a path of at most
-- three edges within it. In this four-state graph, any shortest path is shorter
-- than four edges.
def stronglyConnected (component : State → Prop) : Prop :=
  ∀ state target : State, component state → component target →
    state = target ∨
    asynchronousStep state target ∨
    (∃ middle : State, component middle ∧ asynchronousStep state middle ∧ asynchronousStep middle target) ∨
    (∃ first second : State, component first ∧ component second ∧
      asynchronousStep state first ∧ asynchronousStep first second ∧ asynchronousStep second target)

def complexAttractor (component : State → Prop) : Prop :=
  (∃ state, component state) ∧ closedComponent component ∧ stronglyConnected component ∧
    (∃ first second, component first ∧ component second ∧ first ≠ second)

def canonicalTwoNodeNetworkHasMotifAvoidantAttractor : Prop :=
  complexAttractor prototypicalComponent ∧
    ∀ pattern : Pattern, minimalTrapSpace pattern →
      ¬ ∀ state : State, prototypicalComponent state → inCube pattern state

end GodsHomework.Targets.TwoNodeMotifAvoidant
