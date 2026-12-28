def step(telem, mem):
    alt = telem.get("alt_m", 1.0e5)
    vr = telem.get("v_radial_ms", 0.0)
    vt = telem.get("v_tangential_ms", 0.0)
    va = telem.get("v_air_ms", 0.0)
    r = telem.get("r_m", 6.4e6)
    g = telem.get("local_g_ms2", 9.8)
    q = telem.get("dyn_pressure_pa", 0.0)
    m = max(1.0, telem.get("mass_t", 100.0)) * 1000.0
    fuel = telem.get("stage_fuel_t", 0.0)
    fmax = telem.get("max_thrust_kn", 0.0) * 1000.0
    n = telem.get("engine_count", 1)
    dacc = q * 215.0 / m
    if va > 1500.0:
        grav = g - vt * vt / r
        goal = 58.44
        if va > 9000.0:
            goal = 108.42
        err = (goal - dacc) / goal
        vref = -clamp(250.0 * err, -120.0, 260.0)
        if va < 7000.0:
            vref = vref - 40.0
        need = 0.2 * (vref - vr) + grav
        u = clamp(need / max(0.05, dacc * 0.5), -1.0, 1.0)
        aoa = 30.0 * u
        if dacc < 2.0 and vr < -100.0 and va > 9000.0:
            aoa = 30.0
        return {"aoa_cmd_deg": aoa, "bank_deg": 0.0, "throttle": 0.0}
    out = {"aoa_cmd_deg": 30.0, "bank_deg": 0.0, "throttle": 0.0}
    if alt > 5998.09:
        out["aoa_cmd_deg"] = 1.81
        if alt > 19366.6:
            out["aoa_cmd_deg"] = -30
        return out
    if alt > 1500.0 or fuel <= 0.005 or fmax <= 0.0:
        return out
    if va > 60.0:
        mem["ro"] = clamp(2.0 * q / (va * va) * exp(alt / 8736.0), 1.1, 1.35)
    c = 130.06 * mem.get("ro", 1.225)
    y = telem.get("v_rel_tangential_ms", 0.0)
    if va > abs(vr):
        s = sqrt(va * va - vr * vr)
        y = s if y >= 0.0 else 0.0 - s
    fv = fmax / (1.0 - 0.1026 * exp(0.0 - alt / 8736.0))
    vend = 7.21
    burn = mem.get("burn", 0)
    # fuel in half-second steps at full power; the last step burns whatever is left at full thrust
    m1 = 0.000123135 * fv
    qs = max(0.0, (fuel * 1000.0 - 7.0) / m1)
    n1 = floor(qs) + 1
    fk = 0.1026 * fv
    cut = 0
    vf = 52.0
    if n1 > 31:
        # more fuel than the forecast needs to look at: longer steps, and an end to them
        vf = 30.0
        if n1 > 38:
            n1 = 38
            cut = 1
    fr = qs - floor(qs)
    h = alt
    x = vr
    w = m
    e = 0.0
    v = sqrt(x * x + y * y)
    v0 = v
    if burn == 0:
        # one more half second without engines
        d = c * exp(0.0 - h / 8736.0) * v / w
        ax = 0.0 - d * x + 0.5 * d * y - g
        ay = 0.0 - d * y - 0.5 * d * x
        h = h + 0.5 * x + 0.125 * ax
        x = x + 0.5 * ax
        y = y + 0.5 * ay
        v = sqrt(x * x + y * y)
    k = 0
    lim = 0
    while k < n1:
        dt = 0.5
        if v > vf and k + 2 <= n1:
            dt = 1.0
            k = k + 1
        k = k + 1
        hd = 0.5 * dt
        pr = exp(0.0 - (h + hd * x) / 8736.0)
        t = fv - fk * pr
        d = c * pr * v / w
        z = d + t / w / v
        d = 0.5 * d
        x2 = x + hd * (d * y - z * x - g)
        y2 = y - hd * (z * y + d * x)
        v2 = sqrt(x2 * x2 + y2 * y2)
        w = w - dt * m1
        d = c * pr * v2 / w
        z = d + t / w / v2
        d = 0.5 * d
        x3 = x + dt * (d * y2 - z * x2 - g)
        y3 = y - dt * (z * y2 + d * x2)
        v3 = sqrt(x3 * x3 + y3 * y3)
        if v3 <= vend or x3 > 0.0:
            e = h + x2 * dt * clamp((v - vend) / max(0.5, v - v3), 0.0, 1.0)
            lim = 2
            break
        h = h + dt * x2
        x = x3
        y = y3
        v = v3
        w = w - dt * m1
        if h <= 0.0:
            e = vend - v
            lim = 2
            break
    if lim == 0 and cut > 0 and burn == 0:
        return out
    if lim == 0 and cut == 0:
        # the tanks run dry first: be at the ground when they do
        e = h
        lim = 1
    if burn == 0:
        if lim == 1:
            if e + fr * 86.15 - 0.5 * v0 * 1.31 > -37.46:
                return out
            mem["burn"] = 1
            u = max(0.08, fr) * n
            k2 = clamp(floor(u - 0.000001) + 1, 1, n)
            out["active_engines"] = k2
            out["throttle"] = clamp(u / k2, 0.32, 1.0)
            return out
        if e > 0.25:
            return out
        mem["burn"] = 1
        out["active_engines"] = n
        out["throttle"] = 1.0
        return out
    want = 1.0
    vs = max(0.1, telem.get("v_surface_ms", va))
    if vs <= vend + 0.3:
        if vr > -1.0:
            return out
        want = 0.985 * g * m / fmax
        if vs < 0.55 * vend:
            want = 0.8 * g * m / fmax
    elif lim == 1:
        if e > -0.28:
            want = 1.0 - (e - -0.28) / max(20.0, (fmax / m) * 0.25 * n1 * 0.8)
            want = max(0.1, want)
    elif e > 0.2:
        want = 1.0 - (vs * vs - vend * vend) * 0.5 * (1.0 / max(1.0, alt - e) - 1.0 / max(1.0, alt - 0.0)) * m / fmax
    k2 = clamp(floor(want * n - 0.000001) + 1, 1, n)
    out["active_engines"] = k2
    out["throttle"] = clamp(want * n / k2, 0.32, 1.0)
    return out
