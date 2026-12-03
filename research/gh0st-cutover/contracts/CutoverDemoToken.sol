// SPDX-License-Identifier: MIT
pragma solidity 0.8.30;

/// @notice Standalone demonstration asset. The minter alone may mint or transfer this role.
contract CutoverDemoToken {
    string public constant name = "GH0ST Cutover Demo";
    string public constant symbol = "CUTDEMO";
    uint8 public constant decimals = 18;
    address public minter;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    error NotMinter();
    error InvalidAddress();
    error InsufficientBalance();
    error InsufficientAllowance();

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);
    event MinterTransferred(address indexed previousMinter, address indexed newMinter);

    constructor() {
        minter = msg.sender;
        emit MinterTransferred(address(0), msg.sender);
    }

    function transferMinter(address next) external {
        if (msg.sender != minter) revert NotMinter();
        if (next == address(0)) revert InvalidAddress();
        minter = next;
        emit MinterTransferred(msg.sender, next);
    }

    function mint(address recipient, uint256 amount) external {
        if (msg.sender != minter) revert NotMinter();
        if (recipient == address(0)) revert InvalidAddress();
        totalSupply += amount;
        balanceOf[recipient] += amount;
        emit Transfer(address(0), recipient, amount);
    }

    function transfer(address recipient, uint256 amount) external returns (bool) {
        _transfer(msg.sender, recipient, amount);
        return true;
    }

    function approve(address spender, uint256 amount) external returns (bool) {
        if (spender == address(0)) revert InvalidAddress();
        allowance[msg.sender][spender] = amount;
        emit Approval(msg.sender, spender, amount);
        return true;
    }

    function transferFrom(address from, address recipient, uint256 amount) external returns (bool) {
        uint256 available = allowance[from][msg.sender];
        if (available < amount) revert InsufficientAllowance();
        if (available != type(uint256).max) allowance[from][msg.sender] = available - amount;
        _transfer(from, recipient, amount);
        return true;
    }

    function _transfer(address from, address recipient, uint256 amount) private {
        if (from == address(0) || recipient == address(0)) revert InvalidAddress();
        if (balanceOf[from] < amount) revert InsufficientBalance();
        balanceOf[from] -= amount;
        balanceOf[recipient] += amount;
        emit Transfer(from, recipient, amount);
    }
}
