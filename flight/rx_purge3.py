def step_site(telem, mem):
    cap = max(telem.get("storage_cap_t", 44.0), 44.0)
    used = telem.get("storage_used_t", 0.0)
    T = telem.get("bus_temp_k", 293.0)
    cmd = {"enabled": True, "duty_cycle": 0.03, "drill_rpm": 0.0}
    cmd["heater_kw"] = clamp((248.0 - T) * 4.0, 0.0, 30.0)
    cmd["coolant_loop"] = "stowed" if T < 290.0 else "dual"
    over = used - 0.80 * cap
    if over <= 0.0 or used > 1.6 * cap:
        return cmd
    v = {}
    keep = {"lox": 0.01, "silicon": 0.15, "water_ice": 0.05}
    for c in ["lox", "silicon", "water_ice"]:
        x = telem.get("inv_" + c, 0.0) - keep[c] * cap
        if x > 0.0 and over > 0.0:
            q = min(x, over)
            v[c] = q
            over = over - q
    small = cap < 5000.0
    share = 0.14 if small else 0.22
    piles = ["rare_earths", "metals", "regolith"]
    if small:
        piles = ["rare_earths", "metals", "regolith", "pgms"]
    k = 0
    while over > 0.005 * cap and k < 4:
        k = k + 1
        b = ""
        m = 0.0
        for c in piles:
            if c not in v:
                x = telem.get("inv_" + c, 0.0) - share * cap
                if x > m:
                    m = x
                    b = c
        if b == "":
            break
        q = min(m, over)
        v[b] = q
        over = over - q
    if len(v) > 0:
        cmd["vent"] = v
    return cmd
