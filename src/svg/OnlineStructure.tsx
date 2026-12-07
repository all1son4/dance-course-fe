import { FC } from "react";

import { IIconProps } from "@/types/icons";

export const OnlineStructure: FC<IIconProps> = ({ width = 50, height = 50 }) => {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={width}
      height={height}
      viewBox="0 0 50 50"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <rect x="0.5" y="0.5" width="49" height="49" rx="24.5" fill="#540402" />
      <rect
        x="0.5"
        y="0.5"
        width="49"
        height="49"
        rx="24.5"
        stroke="url(#paint0_linear_187_2029)"
      />
      <path
        d="M28.0215 18C28.0215 16.5858 28.0215 15.8787 28.5327 15.4393C29.0438 15 29.8665 15 31.5119 15C33.1572 15 33.9799 15 34.491 15.4393C35.0022 15.8787 35.0022 16.5858 35.0022 18C35.0022 19.4142 35.0022 20.1213 34.491 20.5607C33.9799 21 33.1572 21 31.5119 21C29.8665 21 29.0438 21 28.5327 20.5607C28.0215 20.1213 28.0215 19.4142 28.0215 18Z"
        stroke="white"
        strokeWidth="1.5"
      />
      <path
        d="M28.0215 32C28.0215 30.5858 28.0215 29.8787 28.5327 29.4393C29.0438 29 29.8665 29 31.5119 29C33.1572 29 33.9799 29 34.491 29.4393C35.0022 29.8787 35.0022 30.5858 35.0022 32C35.0022 33.4142 35.0022 34.1213 34.491 34.5607C33.9799 35 33.1572 35 31.5119 35C29.8665 35 29.0438 35 28.5327 34.5607C28.0215 34.1213 28.0215 33.4142 28.0215 32Z"
        stroke="white"
        strokeWidth="1.5"
      />
      <path
        d="M20.055 30.0431C22.8251 30.0431 25.0296 27.7826 25.0296 25.0048C25.0296 22.2271 22.7839 19.9752 20.0138 19.9752M20.055 30.0431C17.2849 30.0431 14.998 27.7826 14.998 25.0048C14.998 22.2271 17.2437 19.9752 20.0138 19.9752M20.055 30.0431C19.9852 32.1729 21.5444 32.9505 22.6546 32.9912H25.0296M20.0138 19.9752C19.9433 17.8152 21.5296 17.0556 22.6546 17.0078H25.0403"
        stroke="white"
        strokeWidth="1.5"
      />
      <path
        d="M21.7091 23.8789L19.6377 26.0461C19.5596 26.1279 19.4295 26.1284 19.3508 26.0472L18.3789 25.0458"
        stroke="white"
        strokeWidth="1.5"
      />
      <defs>
        <linearGradient
          id="paint0_linear_187_2029"
          x1="25"
          y1="0"
          x2="25"
          y2="50"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor="white" />
          <stop offset="0.495192" stopColor="#E4D2D2" />
          <stop offset="1" stopColor="white" />
        </linearGradient>
      </defs>
    </svg>
  );
};

export default OnlineStructure;
