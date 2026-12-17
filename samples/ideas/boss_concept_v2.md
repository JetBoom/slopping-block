# Boss concept: The Rot King (v2)

A giant mushroom monarch that has spread its mycelium through the whole cavern level.

## Phases

1. **Spore court**: the boss stays on its throne and summons spore minions. Destroy three spore sacs to make it stand up.
2. **Uprooted**: it walks the arena, dragging roots that leave poison trails. Its cap is the weak point; hit it while it slams.
3. **Bloom**: at 25% health it bursts into bioluminescent spores. The lights go out; a ring of glowing fungi around the arena edge keeps the walls readable.

## Arena

- Circular cavern, ~30 m across
- Breakable crates and barrels around the edge (reuse `props/crate.glb`, `props/barrel.glb`)
- Glowing fungi as the only light in phase 3

## Open questions

- Can the player burn the mycelium to shrink the arena?
- ~~Should the minions be variants of `nature/mushroom.glb`?~~ Yes: minions are half-scale `nature/mushroom.glb` variants.
