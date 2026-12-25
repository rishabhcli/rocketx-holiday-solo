def step(telem, mem):
    alt = telem.get("alt_m", 1000.0)
    vr = telem.get("v_radial_ms", 0.0)
    m = max(telem.get("mass_t", 20.0), 0.1)
    fmax = telem.get("max_thrust_kn", 0.0)
    fuel = telem.get("stage_fuel_t", 0.0)
    vtd = telem.get("max_touchdown_speed_ms", 1.2)
    cmd = {"anchor_grapple": alt < 40.0, "active_engines": 1, "throttle": 0.0, "pitch_deg": 90.0}
    if fmax < 0.001 or fuel < 0.001:
        return cmd
    if vr < -0.7 * vtd and alt < 120.0:
        need = (-vr - 0.45 * vtd) * m / fmax
        if need > 0.0:
            cmd["throttle"] = clamp(need / 0.5, 0.32, 1.0)
    return cmd
