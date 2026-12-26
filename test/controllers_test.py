"""Embedded controller checks with a minimal simulator math shim."""
import math
import pathlib
import unittest

FLIGHT = pathlib.Path(__file__).resolve().parents[1] / 'flight'


def program(name, entry='step_site'):
    source = FLIGHT / (name + '.py')
    scope = dict(vars(math), clamp=lambda x, lo, hi: min(max(x, lo), hi))
    exec(compile(source.read_text(), str(source), 'exec'), scope)
    return scope[entry]


class Controllers(unittest.TestCase):
    def test_all_flight_sources_parse(self):
        for source in FLIGHT.glob('*.py'):
            with self.subTest(source=source.name):
                compile(source.read_text(), str(source), 'exec')

    def test_descent_grapple_and_no_thrust(self):
        step = program('nea_descent_v6', 'step')
        result = step({'alt_m': 24, 'max_thrust_kn': 0}, {})
        self.assertTrue(result['anchor_grapple'])
        self.assertEqual(result['throttle'], 0)

    def test_new_thermal_controller_holds_off_until_cool(self):
        step = program('rx_zg1')
        mem = {}
        self.assertFalse(step({'bus_temp_k': 355}, mem)['enabled'])
        self.assertFalse(step({'bus_temp_k': 340}, mem)['enabled'])
        self.assertTrue(step({'bus_temp_k': 325}, mem)['enabled'])

    def test_purge_keeps_reserves_and_limits_the_vent(self):
        step = program('rx_purge3')
        result = step({'storage_cap_t': 100, 'storage_used_t': 88,
                       'inv_silicon': 17, 'inv_regolith': 50}, {})
        self.assertEqual(result['vent'], {'silicon': 2, 'regolith': 6})
        self.assertNotIn('vent', step({'storage_used_t': 5}, {}))

    def test_fuel_controller_stops_drilling_when_ice_is_stocked(self):
        step = program('rx_xfuel')
        result = step({'inv_water_ice': 60, 'storage_cap_t': 100}, {})
        self.assertEqual(result['recipe'], 'electrolyze_ice')
        self.assertEqual(result['drill_rpm'], 0)
