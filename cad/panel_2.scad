// panel_2: 27 pockets
$fn = 28;
panel_w = 89.0;
panel_l = 172.1;
panel_h = 8.05;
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
    knuckles("left");
    knuckles("right");
  }
  pin_hole("left");
  pin_hole("right");
  pocket(17.500, 6.500, 4.00, 60.00);
  pocket(17.500, 12.200, 4.00, 60.00);
  pocket(17.500, 17.900, 4.00, 60.00);
  pocket(17.500, 23.600, 4.00, 60.00);
  pocket(17.500, 29.300, 4.00, 60.00);
  pocket(17.500, 35.000, 4.00, 60.00);
  pocket(17.500, 40.700, 4.00, 60.00);
  pocket(17.500, 46.400, 4.00, 60.00);
  pocket(17.500, 52.100, 4.00, 60.00);
  pocket(17.500, 57.800, 4.00, 60.00);
  pocket(17.500, 63.500, 4.00, 60.00);
  pocket(17.500, 69.200, 4.00, 60.00);
  pocket(17.500, 74.900, 4.00, 60.00);
  pocket(17.500, 80.600, 4.00, 60.00);
  mark("M3.5", 4.500, 86.550);
  pocket(17.500, 86.550, 4.50, 60.00);
  pocket(17.500, 92.750, 4.50, 60.00);
  pocket(17.500, 98.950, 4.50, 60.00);
  pocket(17.500, 105.150, 4.50, 60.00);
  pocket(17.500, 111.350, 4.50, 60.00);
  pocket(17.500, 117.550, 4.50, 60.00);
  pocket(17.500, 123.750, 4.50, 60.00);
  mark("M4", 4.500, 130.200);
  pocket(17.500, 130.200, 5.00, 67.00);
  pocket(17.500, 136.900, 5.00, 67.00);
  pocket(17.500, 143.600, 5.00, 67.00);
  pocket(17.500, 150.300, 5.00, 67.00);
  pocket(17.500, 157.000, 5.00, 67.00);
  pocket(17.500, 163.700, 5.00, 67.00);
}
