def step(telem, mem):
    alt = telem.get("alt_m", 1000.0)
    vr = telem.get("v_radial_ms", 0.0)
    vt = telem.get("v_tangential_ms", 0.0)
    m = max(telem.get("mass_t", 20.0), 0.1)
    fmax = telem.get("max_thrust_kn", 0.0)
    fuel = telem.get("stage_fuel_t", 0.0)
    R = max(10.0, telem.get("body_radius_m", 100.0))
    g0 = max(0.0, telem.get("body_g_ms2", 0.0005))
    vtd = telem.get("max_touchdown_speed_ms", 1.2)
    cmd = {"anchor_grapple": alt < 40.0, "active_engines": 1, "throttle": 0.0, "pitch_deg": 90.0}
    if fmax < 0.001 or fuel < 0.00002:
        return cmd
    r = R + alt
    vs = vt * r / R
    wall = 0.5 * (vs * vs - vt * vt)
    work = 0.8 * g0 * R * alt / r
    left = 0.5 * vr * vr + work - wall
    if vr > -0.10:
        left = 0.0 - wall
    pulses = mem.get("pulses", 0)
    if left < 0.025 and alt > 12.0 and pulses < 3 and vr > -0.75:
        dv = min(0.32 * fmax / m * 0.5, 4600.0 * fuel / m)
        side = 0.0
        if dv > 0.0:
            side = clamp(vt / dv, -0.85, 0.85)
        mem["pulses"] = pulses + 1
        cmd["throttle"] = 0.32
        cmd["pitch_deg"] = -90.0 - degrees(asin(side))
        return cmd
    if vr < -1.42 and alt < 120.0:
        need = (-vr - 0.45 * vtd) * m / fmax
        if need > 0.0:
            cmd["throttle"] = clamp(need / 0.5, 0.32, 1.0)
    return cmd
