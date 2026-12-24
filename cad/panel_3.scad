// panel_3: 19 pockets
$fn = 28;
panel_w = 106.0;
panel_l = 172.1;
panel_h = 10.55;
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
  mark("M4.5", 4.500, 7.750);
  pocket(17.500, 7.750, 6.50, 74.00);
  pocket(17.500, 15.950, 6.50, 74.00);
  pocket(17.500, 24.150, 6.50, 74.00);
  pocket(17.500, 32.350, 6.50, 74.00);
  mark("M5", 4.500, 40.550);
  pocket(17.500, 40.550, 6.50, 74.00);
  pocket(17.500, 48.750, 6.50, 74.00);
  pocket(17.500, 56.950, 6.50, 74.00);
  pocket(17.500, 65.150, 6.50, 74.00);
  pocket(17.500, 73.350, 6.50, 74.00);
  pocket(17.500, 81.550, 6.50, 74.00);
  mark("M6", 4.500, 89.750);
  pocket(17.500, 89.750, 6.50, 84.00);
  pocket(17.500, 97.950, 6.50, 84.00);
  pocket(17.500, 106.150, 6.50, 84.00);
  pocket(17.500, 114.350, 6.50, 84.00);
  pocket(17.500, 122.550, 6.50, 84.00);
  mark("M7", 4.500, 131.250);
  pocket(17.500, 131.250, 7.50, 84.00);
  pocket(17.500, 140.450, 7.50, 84.00);
  pocket(17.500, 149.650, 7.50, 84.00);
  pocket(17.500, 158.850, 7.50, 84.00);
}
