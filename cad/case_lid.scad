$fn = 24;
W = 204.79999999999998;
L = 174.1;
wall = 124.0;
roof = 6.0;
hinge_r = 4.2;
hinge_d = 3.3;
// Closed orientation: rim at z=0, support roof on top.
// For printing, turn the lid over so the opening faces up.
difference() {
  union() {
    cube([W, L, roof + wall]);
    for (i = [0 : 4]) {
      translate([41 + i * 34, L + 3.2, 0]) rotate([-90, 0, 0])
        cylinder(h=12, r=hinge_r);
    }
  }
  translate([1.4, 1.4, -0.2]) cube([W - 2.8, L - 2.8, wall + 0.2]);
  // recess for foam on the inner face of the support roof
  translate([6, 6, wall - 0.2]) cube([W - 12, L - 12, 3.4]);
  translate([16, L + 3.2, 0]) rotate([-90, 0, 0]) cylinder(h=W - 24, d=hinge_d);
}
