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
        goal = 90.0
        if va > 9000.0:
            goal = 100.0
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
    if va > 420.0 or alt > 6000.0 or fuel <= 0.005 or fmax <= 0.0:
        return out
    sink = max(0.0, 0.0 - vr)
    vs = max(0.1, telem.get("v_surface_ms", va))
    vend = 5.0
    ro = 1.225
    if va > 40.0:
        ro = clamp(2.0 * q / (va * va) * exp(alt / 8736.0), 1.1, 1.35)
    mid = 0.5 * alt
    # along the path: constant thrust, drag growing with the square of speed, gravity by the mean slope; this has an exact stopping distance
    kd = 0.5 * ro * exp(0.0 - mid / 8736.0) * 260.12 * 1.05 / m
    fm = fmax / (1.0 - 0.1026 * exp(0.0 - alt / 8736.0)) * (1.0 - 0.1026 * exp(0.0 - mid / 8736.0))
    sg = clamp(sink / vs, 0.4, 1.0)
    sb = sg + 0.4 * (1.0 - sg)
    at = fm * 1.02 / m
    s2 = vs * vs
    e2 = vend * vend
    if mem.get("burn", 0) == 0:
        net = 0.94 * at - g * sb
        stop = sb * log((net + kd * s2) / (net + kd * e2)) / (2.0 * kd)
        if stop + 0.5 * sink + 8.0 < alt:
            return out
        mem["burn"] = 1
    out["aoa_cmd_deg"] = 30.0
    want = 1.0
    if vs <= vend + 0.4:
        if sink < 0.4 * vend:
            return out
        want = 0.97 * g * m / fmax
    else:
        h = max(0.5, alt - 1.0)
        lo = 0.0
        hi = 1.0
        for j in range(9):
            t = 0.5 * (lo + hi)
            net = t * at - g * sb
            x = net + kd * s2
            y = net + kd * e2
            if y > 0.01 and sb * log(x / y) / (2.0 * kd) < h:
                hi = t
            else:
                lo = t
        want = hi
    k2 = 1
    while k2 < n and want * n / k2 > 1.0:
        k2 = k2 + 1
    out["active_engines"] = k2
    out["throttle"] = clamp(want * n / k2, 0.32, 1.0)
    return out
