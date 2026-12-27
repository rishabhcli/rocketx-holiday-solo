def step(telem, mem):
    alt = telem.get("alt_m", 0.0)
    vr = telem.get("v_radial_ms", 0.0)
    vt = telem.get("v_tangential_ms", 0.0)
    r = max(telem.get("r_m", 1737400.0), 1.0)
    g = telem.get("local_g_ms2", 1.62)
    m = max(telem.get("mass_t", 100.0), 0.1)
    fmax = telem.get("max_thrust_kn", 0.0)
    ne = int(max(1, telem.get("engine_count", 1)))
    cmd = {"throttle": 0.0, "pitch_deg": 90.0, "active_engines": 1}
    if mem.get("done", 0) == 1 or fmax <= 0.0:
        return cmd
    mu = g * r * r
    ht = 62000.0
    rp = r - alt + ht
    amax = fmax / m
    # speed for a near circular orbit at the height we are at
    ra = r + 9000.0
    vgo = sqrt(mu * (2.0 / r - 2.0 / (r + ra))) - vt
    if vgo <= 0.5 and alt > 50000.0 and vr > -8.0:
        mem["done"] = 1
        return cmd
    a = min(3.6, 0.97 * amax)
    if vgo < 60.0:
        a = clamp(vgo / 12.0, 0.45, a)
    if alt < 400.0 and vr < 45.0:
        a = min(5.0, 0.97 * amax)
        nr = a
        nt = 0.0
    else:
        vd = clamp((ht - alt) / 95.0, -30.0, 185.0)
        nr = g - vt * vt / r + (vd - vr) / 9.0
        nr = clamp(nr, -0.3 * a, 0.96 * a)
        nt = sqrt(max(a * a - nr * nr, 0.0))
        if vgo <= 0.5:
            nt = 0.0
            nr = max(nr, 0.0)
            a = nr
    one = amax / ne
    if a < 0.2 * one:
        return cmd
    n = 1
    while n < ne and n * one * 0.97 < a:
        n = n + 1
    cmd["active_engines"] = n
    cmd["throttle"] = clamp(a / (n * one), 0.32, 1.0)
    cmd["pitch_deg"] = clamp(degrees(atan2(nr, nt)), -30.0, 90.0)
    return cmd
