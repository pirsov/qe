// drill_3 СВЕРЛО: 12 pockets
$fn = 28;
panel_w = 194.0;
panel_l = 205.7;
panel_h = 17.95;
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
    knuckles("right");
  }
  pin_hole("left");
  pin_hole("right");
  mark("СВЕРЛО", 1.2, panel_l - 3.2);
  mark("11.5", 4.500, 10.450);
  pocket(16.500, 10.450, 11.90, 146.00);
  mark("12", 4.500, 24.300);
  pocket(16.500, 24.300, 12.40, 155.00);
  pocket(16.500, 38.400, 12.40, 155.00);
  mark("12.5", 4.500, 52.750);
  pocket(16.500, 52.750, 12.90, 155.00);
  mark("13", 4.500, 67.600);
  pocket(16.500, 67.600, 13.40, 155.00);
  mark("13.3", 4.500, 82.850);
  pocket(16.500, 82.850, 13.70, 164.00);
  pocket(16.500, 98.250, 13.70, 164.00);
  mark("13.5", 4.500, 113.750);
  pocket(16.500, 113.750, 13.90, 164.00);
  mark("14", 4.500, 129.600);
  pocket(16.500, 129.600, 14.40, 164.00);
  pocket(16.500, 145.700, 14.40, 164.00);
  mark("14.5", 4.500, 162.050);
  pocket(16.500, 162.050, 14.90, 173.00);
  pocket(16.500, 178.650, 14.90, 173.00);
}
