// tap_uchet_1 УЧЁТ: 52 pockets
$fn = 28;
panel_w = 169.4;
panel_l = 205.7;
panel_h = 9.55;
hinge_r = 4.0;
hinge_d = 3.3;
knuckle = 7.5;

module pocket(x, cy, tool, length) {
  // Channel is wider than the tool. The top lips are narrower, so the tool snaps in.
  bite = min(0.55, max(0.24, tool * 0.07));
  ch = tool + 0.70;
  opening = max(0.85, tool - bite);
  cz = panel_h - ch/2 - 0.45;
  translate([x, cy, cz]) rotate([0, 90, 0]) cylinder(h=length, d=ch);
  translate([x, cy - opening/2, cz]) cube([length, opening, panel_h - cz + 0.15]);
}

module mark(txt, x, cy) {
  translate([x, cy, panel_h - 0.6])
    linear_extrude(0.75) text(txt, size=3.2, font="Noto Sans", halign="left", valign="center");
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
    knuckles("left");
  }
  pin_hole("left");
  mark("УЧЁТ", 1.2, panel_l - 3.2);
  mark("M1.4", 4.500, 6.000);
  pocket(16.500, 6.000, 2.50, 44.00);
  pocket(16.500, 10.700, 2.50, 44.00);
  pocket(16.500, 15.400, 2.50, 44.00);
  mark("M2.2", 4.500, 20.250);
  pocket(16.500, 20.250, 2.80, 49.00);
  pocket(16.500, 25.250, 2.80, 49.00);
  pocket(16.500, 30.250, 2.80, 49.00);
  pocket(16.500, 35.250, 2.80, 49.00);
  pocket(16.500, 40.250, 2.80, 49.00);
  mark("M2.5", 4.500, 45.250);
  pocket(16.500, 45.250, 2.80, 54.00);
  pocket(16.500, 50.250, 2.80, 54.00);
  pocket(16.500, 55.250, 2.80, 54.00);
  pocket(16.500, 60.250, 2.80, 54.00);
  pocket(16.500, 65.250, 2.80, 54.00);
  pocket(16.500, 70.250, 2.80, 54.00);
  pocket(16.500, 75.250, 2.80, 54.00);
  pocket(16.500, 80.250, 2.80, 54.00);
  mark("M3", 4.500, 85.600);
  pocket(16.500, 85.600, 3.50, 60.00);
  pocket(16.500, 91.300, 3.50, 60.00);
  pocket(16.500, 97.000, 3.50, 60.00);
  pocket(16.500, 102.700, 3.50, 60.00);
  pocket(16.500, 108.400, 3.50, 60.00);
  pocket(16.500, 114.100, 3.50, 60.00);
  pocket(16.500, 119.800, 3.50, 60.00);
  pocket(16.500, 125.500, 3.50, 60.00);
  pocket(16.500, 131.200, 3.50, 60.00);
  pocket(16.500, 136.900, 3.50, 60.00);
  pocket(16.500, 142.600, 3.50, 60.00);
  pocket(16.500, 148.300, 3.50, 60.00);
  pocket(16.500, 154.000, 3.50, 60.00);
  pocket(16.500, 159.700, 3.50, 60.00);
  pocket(16.500, 165.400, 3.50, 60.00);
  pocket(16.500, 171.100, 3.50, 60.00);
  pocket(16.500, 176.800, 3.50, 60.00);
  pocket(16.500, 182.500, 3.50, 60.00);
  pocket(16.500, 188.200, 3.50, 60.00);
  pocket(16.500, 193.900, 3.50, 60.00);
  pocket(90.900, 6.500, 3.50, 60.00);
  pocket(90.900, 12.200, 3.50, 60.00);
  pocket(90.900, 17.900, 3.50, 60.00);
  mark("M3.5", 78.900, 23.850);
  pocket(90.900, 23.850, 4.00, 60.00);
  pocket(90.900, 30.050, 4.00, 60.00);
  pocket(90.900, 36.250, 4.00, 60.00);
  pocket(90.900, 42.450, 4.00, 60.00);
  pocket(90.900, 48.650, 4.00, 60.00);
  pocket(90.900, 54.850, 4.00, 60.00);
  mark("M4", 78.900, 61.300);
  pocket(90.900, 61.300, 4.50, 67.00);
  pocket(90.900, 68.000, 4.50, 67.00);
  pocket(90.900, 74.700, 4.50, 67.00);
  mark("M5", 78.900, 82.150);
  pocket(90.900, 82.150, 6.00, 74.00);
  pocket(90.900, 90.350, 6.00, 74.00);
  pocket(90.900, 98.550, 6.00, 74.00);
  pocket(90.900, 106.750, 6.00, 74.00);
}
