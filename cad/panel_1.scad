// panel_1: 65 pockets
$fn = 28;
panel_w = 147.0;
panel_l = 172.1;
panel_h = 7.05;
hinge_r = 4.0;
hinge_d = 3.3;
knuckle = 7.5;

module pocket(x, cy, d, length) {
  ch = d + 0.20;
  opening = max(1.15, d - 0.40);
  cz = panel_h - ch/2 - 0.45;
  translate([x, cy, cz]) rotate([0, 90, 0]) cylinder(h=length, d=ch);
  translate([x, cy - opening/2, cz]) cube([length, opening, panel_h - cz + 0.15]);
}

module mark(txt, x, cy) {
  translate([x, cy, panel_h - 0.6])
    linear_extrude(0.75) text(txt, size=3.4, font="Noto Sans", halign="left", valign="center");
}

module knuckles(side) {
  x = side == "left" ? -hinge_r + 0.6 : panel_w + hinge_r - 0.6;
  n = max(1, floor((panel_l - 10) / (knuckle * 2)));
  start = (panel_l - (n * 2 - 1) * knuckle) / 2;
  shift = side == "right" ? knuckle : 0;
  for (i = [0 : n - 1]) {
    yy = start + shift + i * knuckle * 2;
    translate([x, yy + knuckle/2, panel_h]) rotate([90, 0, 0])
      cylinder(h=knuckle, r=hinge_r, center=true);
  }
}

module pin_hole(side) {
  x = side == "left" ? -hinge_r + 0.6 : panel_w + hinge_r - 0.6;
  translate([x, -1, panel_h]) rotate([-90, 0, 0]) cylinder(h=panel_l + 2, d=hinge_d);
}

difference() {
  union() {
    cube([panel_w, panel_l, panel_h]);
    knuckles("right");
  }
  pin_hole("right");
  mark("M1", 4.500, 6.000);
  pocket(17.500, 6.000, 3.00, 44.00);
  pocket(17.500, 10.700, 3.00, 44.00);
  pocket(17.500, 15.400, 3.00, 44.00);
  pocket(17.500, 20.100, 3.00, 44.00);
  mark("M1.1", 4.500, 24.800);
  pocket(17.500, 24.800, 3.00, 44.00);
  pocket(17.500, 29.500, 3.00, 44.00);
  mark("M1.2", 4.500, 34.200);
  pocket(17.500, 34.200, 3.00, 44.00);
  pocket(17.500, 38.900, 3.00, 44.00);
  pocket(17.500, 43.600, 3.00, 44.00);
  pocket(17.500, 48.300, 3.00, 44.00);
  mark("M1.4", 4.500, 53.000);
  pocket(17.500, 53.000, 3.00, 44.00);
  pocket(17.500, 57.700, 3.00, 44.00);
  pocket(17.500, 62.400, 3.00, 44.00);
  pocket(17.500, 67.100, 3.00, 44.00);
  mark("M1.6", 4.500, 71.800);
  pocket(17.500, 71.800, 3.00, 44.00);
  pocket(17.500, 76.500, 3.00, 44.00);
  pocket(17.500, 81.200, 3.00, 44.00);
  pocket(17.500, 85.900, 3.00, 44.00);
  mark("M1.7", 4.500, 90.600);
  pocket(17.500, 90.600, 3.00, 44.00);
  pocket(17.500, 95.300, 3.00, 44.00);
  mark("M1.8", 4.500, 100.000);
  pocket(17.500, 100.000, 3.00, 44.00);
  pocket(17.500, 104.700, 3.00, 44.00);
  pocket(17.500, 109.400, 3.00, 44.00);
  pocket(17.500, 114.100, 3.00, 44.00);
  mark("M2", 4.500, 118.950);
  pocket(17.500, 118.950, 3.30, 49.00);
  pocket(17.500, 123.950, 3.30, 49.00);
  pocket(17.500, 128.950, 3.30, 49.00);
  pocket(17.500, 133.950, 3.30, 49.00);
  pocket(17.500, 138.950, 3.30, 49.00);
  pocket(17.500, 143.950, 3.30, 49.00);
  pocket(17.500, 148.950, 3.30, 49.00);
  pocket(17.500, 153.950, 3.30, 49.00);
  mark("M2.2", 4.500, 158.950);
  pocket(17.500, 158.950, 3.30, 49.00);
  pocket(17.500, 163.950, 3.30, 49.00);
  pocket(82.500, 6.150, 3.30, 49.00);
  pocket(82.500, 11.150, 3.30, 49.00);
  pocket(82.500, 16.150, 3.30, 49.00);
  pocket(82.500, 21.150, 3.30, 49.00);
  mark("M2.3", 69.500, 26.150);
  pocket(82.500, 26.150, 3.30, 49.00);
  pocket(82.500, 31.150, 3.30, 49.00);
  mark("M2.5", 69.500, 36.150);
  pocket(82.500, 36.150, 3.30, 54.00);
  pocket(82.500, 41.150, 3.30, 54.00);
  pocket(82.500, 46.150, 3.30, 54.00);
  pocket(82.500, 51.150, 3.30, 54.00);
  pocket(82.500, 56.150, 3.30, 54.00);
  pocket(82.500, 61.150, 3.30, 54.00);
  pocket(82.500, 66.150, 3.30, 54.00);
  pocket(82.500, 71.150, 3.30, 54.00);
  pocket(82.500, 76.150, 3.30, 54.00);
  mark("M2.6", 69.500, 81.150);
  pocket(82.500, 81.150, 3.30, 54.00);
  pocket(82.500, 86.150, 3.30, 54.00);
  mark("M3", 69.500, 91.500);
  pocket(82.500, 91.500, 4.00, 60.00);
  pocket(82.500, 97.200, 4.00, 60.00);
  pocket(82.500, 102.900, 4.00, 60.00);
  pocket(82.500, 108.600, 4.00, 60.00);
  pocket(82.500, 114.300, 4.00, 60.00);
  pocket(82.500, 120.000, 4.00, 60.00);
  pocket(82.500, 125.700, 4.00, 60.00);
  pocket(82.500, 131.400, 4.00, 60.00);
  pocket(82.500, 137.100, 4.00, 60.00);
  pocket(82.500, 142.800, 4.00, 60.00);
  pocket(82.500, 148.500, 4.00, 60.00);
  pocket(82.500, 154.200, 4.00, 60.00);
  pocket(82.500, 159.900, 4.00, 60.00);
  pocket(82.500, 165.600, 4.00, 60.00);
}
